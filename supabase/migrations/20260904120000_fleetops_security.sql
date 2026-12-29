-- FleetOps only. Do not push shared-project Auth configuration.
BEGIN;
ALTER TABLE public.fleetops_pos_connections ADD COLUMN demo_config jsonb NOT NULL DEFAULT '{}'::jsonb;
UPDATE public.fleetops_pos_connections SET demo_config = jsonb_build_object('mockShopId', credentials->>'mockShopId')
WHERE jsonb_typeof(credentials->'mockShopId') = 'string'
  AND length(credentials->>'mockShopId') <= 100;
ALTER TABLE public.fleetops_pos_connections ADD CONSTRAINT fleetops_demo_config_shape
CHECK (jsonb_typeof(demo_config) = 'object' AND demo_config - 'mockShopId' = '{}'::jsonb
  AND (NOT demo_config ? 'mockShopId' OR (jsonb_typeof(demo_config->'mockShopId') = 'string' AND length(demo_config->>'mockShopId') <= 100)));
REVOKE ALL ON public.fleetops_pos_connections FROM anon, authenticated;
GRANT SELECT (id, shop_id, provider, is_connected, demo_config, last_sync_at, created_at) ON public.fleetops_pos_connections TO authenticated;
GRANT INSERT (shop_id, provider, is_connected, demo_config), UPDATE (is_connected, demo_config, last_sync_at) ON public.fleetops_pos_connections TO authenticated;

DROP POLICY "FleetOps shop owners can insert shops" ON public.fleetops_shops;
CREATE POLICY "FleetOps provisioned owners insert shops" ON public.fleetops_shops FOR INSERT TO authenticated
WITH CHECK (public.fleetops_is_admin() OR (owner_id = auth.uid() AND EXISTS
  (SELECT 1 FROM public.fleetops_user_roles WHERE user_id = auth.uid() AND role = 'shop')));

-- Payment columns are service-only; users may only change fulfillment through the RPC below.
REVOKE ALL ON public.fleetops_bookings FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.fleetops_bookings FROM authenticated;
GRANT UPDATE (notes) ON public.fleetops_bookings TO authenticated;
ALTER TABLE public.fleetops_bookings ADD COLUMN stripe_refund_status text;

CREATE FUNCTION public.fleetops_update_booking_status(booking_id uuid, next_status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE b public.fleetops_bookings;
BEGIN
  SELECT * INTO b FROM public.fleetops_bookings WHERE id = booking_id FOR UPDATE;
  IF NOT FOUND OR NOT (public.fleetops_is_admin() OR EXISTS
    (SELECT 1 FROM public.fleetops_shops WHERE id = b.shop_id AND owner_id = auth.uid())) THEN
    RAISE EXCEPTION 'Booking unavailable' USING ERRCODE = '42501';
  END IF;
  IF NOT ((b.status = 'confirmed' AND next_status IN ('completed', 'cancelled'))
       OR (b.status = 'completed' AND next_status = 'cancelled')) THEN
    RAISE EXCEPTION 'Invalid booking transition' USING ERRCODE = '22023';
  END IF;
  UPDATE public.fleetops_bookings SET status = next_status, updated_at = now() WHERE id = booking_id;
END $$;
REVOKE ALL ON FUNCTION public.fleetops_update_booking_status(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fleetops_update_booking_status(uuid,text) TO authenticated;

CREATE TABLE public.fleetops_checkout_attempts (
  id uuid PRIMARY KEY REFERENCES public.fleetops_bookings(id),
  request_hash text NOT NULL,
  token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.fleetops_payment_events (
  id text PRIMARY KEY,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.fleetops_booking_emails (
  booking_id uuid PRIMARY KEY REFERENCES public.fleetops_bookings(id),
  sent_at timestamptz,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0
);
ALTER TABLE public.fleetops_checkout_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fleetops_payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fleetops_booking_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fleetops_checkout_attempts, public.fleetops_payment_events, public.fleetops_booking_emails FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.fleetops_checkout_attempts, public.fleetops_payment_events, public.fleetops_booking_emails TO service_role;

CREATE FUNCTION public.fleetops_reserve_booking(draft jsonb, request_hash text, token_hash text)
RETURNS public.fleetops_bookings LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE b public.fleetops_bookings; a public.fleetops_checkout_attempts;
BEGIN
  -- Serialize retries first, then all reservations for this equipment.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(draft->>'id', 0));
  SELECT * INTO a FROM public.fleetops_checkout_attempts WHERE id = (draft->>'id')::uuid;
  IF FOUND THEN
    IF a.request_hash <> request_hash OR a.token_hash <> token_hash THEN
      RAISE EXCEPTION 'Checkout attempt does not match' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO b FROM public.fleetops_bookings WHERE id = a.id;
    RETURN b;
  END IF;
  PERFORM 1 FROM public.fleetops_equipment WHERE id = (draft->>'equipment_id')::uuid
    AND shop_id = (draft->>'shop_id')::uuid AND visible AND status = 'available' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Equipment unavailable' USING ERRCODE = 'P0001'; END IF;
  -- Expired drafts remain blocking until Stripe cancellation/reconciliation succeeds.
  IF EXISTS (SELECT 1 FROM public.fleetops_bookings WHERE equipment_id = (draft->>'equipment_id')::uuid
    AND status IN ('pending','confirmed') AND start_date <= (draft->>'end_date')::date
    AND end_date >= (draft->>'start_date')::date) THEN
    RAISE EXCEPTION 'Dates unavailable' USING ERRCODE = 'P0001';
  END IF;
  b := jsonb_populate_record(NULL::public.fleetops_bookings, draft);
  b.status := 'pending'; b.created_at := now(); b.updated_at := now();
  INSERT INTO public.fleetops_bookings SELECT b.*;
  INSERT INTO public.fleetops_checkout_attempts(id, request_hash, token_hash) VALUES(b.id, request_hash, token_hash);
  RETURN b;
END $$;
REVOKE ALL ON FUNCTION public.fleetops_reserve_booking(jsonb,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleetops_reserve_booking(jsonb,text,text) TO service_role;

CREATE FUNCTION public.fleetops_claim_booking_email(target_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.fleetops_booking_emails(booking_id) VALUES(target_id) ON CONFLICT DO NOTHING;
  UPDATE public.fleetops_booking_emails SET lease_until = now() + interval '2 minutes', attempts = attempts + 1
  WHERE booking_id = target_id AND sent_at IS NULL AND (lease_until IS NULL OR lease_until < now());
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.fleetops_claim_booking_email(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleetops_claim_booking_email(uuid) TO service_role;

UPDATE storage.buckets SET file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','image/gif','image/avif']
WHERE id IN ('fleetops-equipment-images','fleetops-shop-logos');
COMMIT;
