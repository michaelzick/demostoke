// OpenNext emits this JavaScript module after Next.js completes its type check.
declare module '*/.open-next/worker.js' {
  const worker: {
    fetch(request: Request, env: CloudflareEnv & { reportCatalogFailure(): void },
      context: import('@cloudflare/workers-types').ExecutionContext): Promise<Response>;
  };
  export default worker;
}
