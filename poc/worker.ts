/**
 * PoC (studio#32) — HTTP path, WORKERS-GRADE isolation: a minimal Cloudflare
 * Worker that accepts vitest-style suite source over HTTP and executes it in
 * a fresh Dynamic Worker Loader ISOLATE (one per suite digest), returning the
 * structured ExecRunOutcome.
 *
 *   npx wrangler dev -c poc/wrangler.jsonc --port 8124
 *   curl -X POST localhost:8124/run --data-binary @poc/sample-suite.mjs
 *
 * Architecture (the chosen one — see poc/README.md):
 *   - `env.SUITE_LOADER` (Worker Loader binding, open beta, works locally in
 *     workerd today) spawns the isolate; `buildWorkerCode` (src/exec/runner.ts)
 *     assembles the module map: entry + harness + the suite bytes VERBATIM +
 *     the generated "vitest" / "suite:env" shim modules.
 *   - `env: {}` inside the isolate — ZERO ambient authority (pinned by the
 *     repo's unit tests). No KV, no secrets, no loader recursion.
 *   - `globalOutbound` = the PocGateway loopback entrypoint below: every
 *     fetch the suite makes is delivered to the parent-owned gateway, floored
 *     (metadata/loopback/RFC1918/CGNAT/ULA refused, re-checked per redirect
 *     hop), verb-gated, and recorded OUT-OF-BAND so a caught refusal still
 *     fails the run (drained via the drainViolations RPC after the isolate
 *     returns).
 *   - limits: cpuMs in-isolate breaker + parent wall-clock race.
 *
 * This file reuses the repo's production exec modules — the PoC is the thin
 * HTTP mount proving "arbitrary source in → isolated run → typed results out".
 */
import { WorkerEntrypoint } from 'cloudflare:workers'
import {
  createOutboundGateway,
  unavailableExecRunner,
  workerLoaderExecRunner,
  type OutboundGatewayLike,
  type WorkerLoaderLike,
} from '../src/exec/runner.js'
import type { ExecRunRequest } from '../src/exec/dialect.js'

interface Env {
  SUITE_LOADER?: WorkerLoaderLike
  SUITE_OUTBOUND?: { fetch(request: Request): Promise<Response>; drainViolations?: () => Promise<unknown> }
}

/** Module-level sink: the loopback service binding is served in-isolate, so
 *  the runner's drain sees the same record the gateway wrote. */
const gateway: OutboundGatewayLike = createOutboundGateway()

export class PocGateway extends WorkerEntrypoint {
  async fetch(request: Request): Promise<Response> {
    return gateway.fetch(request)
  }
  async drainViolations() {
    return gateway.drainViolations()
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data, null, 2), { status, headers: { 'content-type': 'application/json' } })

    if (request.method !== 'POST' || url.pathname !== '/run') {
      return json({
        poc: 'studio#32 dynamic vitest-compatible execution (Worker Loader isolate)',
        endpoint: 'POST /run  (body = suite module source; ?origin=&seed=&sandbox=1&kind=module)',
        loader: env.SUITE_LOADER !== undefined,
        outbound: env.SUITE_OUTBOUND !== undefined,
      })
    }

    const source = await request.text()
    if (source.trim() === '') return json({ error: 'empty suite source' }, 400)

    const runner =
      env.SUITE_LOADER !== undefined
        ? workerLoaderExecRunner(env.SUITE_LOADER, { outbound: env.SUITE_OUTBOUND })
        : unavailableExecRunner()

    // The isolate id is content-derived (production passes the card's pinned
    // digest). Without one, every run would share the `inline` id and a
    // warm-reused isolate's spent module registration would yield 0 tests for
    // new bytes. The PoC hashes the source AND appends a nonce so each run
    // gets a demonstrably fresh, single-use isolate.
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
    const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
    const digest = `sha256:${hex}#${crypto.randomUUID()}`

    const req: ExecRunRequest = {
      artifactKind: url.searchParams.get('kind') === 'module' ? 'module' : 'document',
      testsSource: source,
      exportName: url.searchParams.get('export') ?? undefined,
      origin: url.searchParams.get('origin') ?? 'https://example.com',
      vars: {},
      environment: 'public',
      sandbox: url.searchParams.get('sandbox') === '1',
      seed: Number(url.searchParams.get('seed') ?? 42),
      declarativeRows: 0,
      digest,
    }
    return json(await runner.run(req))
  },
}
