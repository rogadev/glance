# Vercel playbook

Rules for repos that deploy to Vercel, on top of the standards files. The repo's own docs and patterns still win.

## Check the version first

Vercel's defaults change by project age, plan, and framework version. Read `vercel.json`, the framework version, and any documented project settings (Fluid compute, function duration, memory). When this playbook and Vercel's current docs disagree, the docs win.

## Runtimes

- **The Node.js runtime is the default** for functions and supports the full Node API. Vercel recommends moving off the Edge runtime, and `runtime = 'edge'` is deprecated from Next.js 16.3: new code choosing it is a finding.
- **An instance is shared, and doesn't last.** With Fluid compute, the default for new projects, one instance serves several requests at once with the same module state. Never keep per-request or per-user data in module scope: it leaks to another user. Don't rely on memory surviving to a later request either, and write files only to `/tmp`, which does not persist.
- **Background work uses `waitUntil`** from `@vercel/functions` (or the framework's equivalent), never an unawaited promise.

## Configuration and secrets

- **Environment variables are set per environment** (Development, Preview, Production). Code reads them through the repo's validated config module, and secrets never reach client bundles (see the framework playbook for the public-prefix rule).
- **Preview deployments are real deployments.** Treat them as reachable: they need the same auth, and they must not write to production data unless the repo intends it.

## Caching and rendering

- **Cache deliberately.** Static pages, ISR revalidation windows, and `Cache-Control` headers are choices the change should make on purpose, per route.
- **Never cache per-user responses** in a shared CDN cache. Personalized routes are dynamic, or they vary on the right header.

## Databases and connections

- **Serverless functions scale out.** Use a pooled connection string or an HTTP-based database driver, and create clients so a warm instance reuses them without holding per-request data in module scope.

## Cost and limits

- **Request and response bodies are capped at 4.5 MB** by default (a streamed response isn't, and a larger request limit is in beta). Send large uploads straight to storage from the browser.
- **Function duration and memory are bounded by plan and config.** Stream long responses, and move long jobs to a queue or background function.
- **Image optimization and routing middleware are billed per use.** Keep middleware matchers narrow and its logic light, and let static assets bypass it.

## Vercel-specific slop

- Edge runtime in new code, then Node-only dependencies patched around.
- Unpooled database connections opened per request.
- Middleware that matches every path, including static assets.
- Fire-and-forget promises in functions.
