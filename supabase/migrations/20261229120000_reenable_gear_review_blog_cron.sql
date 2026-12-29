-- Resume weekly gear-review drafts (Saturday 10am PT). The generator now searches
-- through Firecrawl; deploy generate-gear-review-blog-draft before applying this.
DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid
  INTO v_job_id
  FROM cron.job
  WHERE jobname = 'gear-review-blog-generation-weekly-gate';

  IF v_job_id IS NULL THEN
    RAISE EXCEPTION 'Cron job gear-review-blog-generation-weekly-gate does not exist';
  END IF;

  PERFORM cron.alter_job(v_job_id, active := true);
END;
$$;
