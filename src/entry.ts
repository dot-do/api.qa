/**
 * entry.ts — the wrangler entry (wrangler.jsonc "main"), and NOTHING but the
 * mount plate. It re-exports the whole deployed surface of src/worker.ts —
 * the default { fetch, scheduled } handler plus the Durable Object classes
 * wrangler discovers as named exports of `main` — PLUS the workerd-only
 * SuiteGateway entrypoint (the A.8.6.3 egress gateway the SUITE_OUTBOUND
 * loopback service binding names).
 *
 * WHY A SEPARATE FILE: src/exec/gateway.ts imports `cloudflare:workers`,
 * which only the workerd runtime resolves — and the vitest suite imports
 * src/worker.ts directly (createApp and friends). So the runtime-only import
 * lives here, one file ABOVE the module every test resolves, and the test
 * graph never sees it (the same entry-only import trick the apis-vin worker
 * uses). test/suite-loader-enrollment.test.ts pins this split.
 *
 * The share images come in here for the same reason: src/site/png.ts imports a
 * .wasm and three fonts. They're also kept in the edge cache here, because
 * drawing one takes about a tenth of a second.
 */
import worker, { createApp, type Env, type ExecutionContextLike } from './worker.js'
import { png } from './site/png.js'

export default {
  ...worker,
  async fetch(request: Request, env: Env, ctx: ExecutionContextLike): Promise<Response> {
    const app = createApp(env, { png })
    if (request.method !== 'GET' || !/^\/og(\/.+)?\.png$/.test(new URL(request.url).pathname)) return app.fetch(request)
    const edge = (caches as unknown as { default: Cache }).default
    const kept = await edge.match(request)
    if (kept) return kept
    const drawn = await app.fetch(request)
    if (drawn.ok) ctx.waitUntil(edge.put(request, drawn.clone()))
    return drawn
  },
}
export { DomainCooldown, MonitorSchedulerDO } from './worker.js'
export { SuiteGateway } from './exec/gateway.js'
