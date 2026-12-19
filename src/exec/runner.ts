/**
 * The HOSTED `api.qa/vitest@1` runner — a Cloudflare Worker Loader isolate
 * per run — plus the typed "the capability is not provisioned here" runner.
 *
 * A.8.6.3's execution invariants, mapped onto the Worker Loader primitive:
 *
 *   FRESH, SINGLE-USE ISOLATE — the loader id covers EVERYTHING the loaded
 *   program contains (`loaderProgramId`): the suite bytes, the harness, and
 *   the target's origin, vars, seed and sandbox flag. Two targets never share
 *   a program, so neither the modules nor a suite's module globals can carry
 *   one target's data into another's verdict. The run's entire result crosses
 *   the boundary once, as the entry's Response body.
 *
 *   ZERO AMBIENT AUTHORITY — `env` is the EMPTY OBJECT, always. No
 *   SIGNING_KEY, no KV, no DO namespaces, no loader binding (no recursion),
 *   no vars. The run's inputs (origin, vars, seed, sandbox) travel as the
 *   generated `"suite:env"` MODULE — data compiled into the module map, not a
 *   binding. `buildWorkerCode` is exported so a unit test pins `env: {}`
 *   forever.
 *
 *   THE NETWORK FLOOR — `globalOutbound` is REQUIRED: every fetch the isolate
 *   makes is delivered to a parent-owned gateway that applies
 *   `isFloorBlockedHost` per request and per redirect hop (`gatewayFetch`,
 *   the same floor the local runner's gated fetch applies). A refusal is
 *   recorded OUT-OF-BAND in the parent's own violation sink
 *   (`createOutboundGateway`), drained by the runner after the isolate
 *   returns and folded into the verdict — so suite code that catches the
 *   refusal (or tampers with anything inside the isolate) still FAILS the
 *   run, identically to the local runner (A.8.6.3 fail-closed totality).
 *   Leaving `globalOutbound` unspecified would inherit the verifier's OWN
 *   network access — the one catastrophic misconfiguration — so a runner
 *   constructed without an outbound gateway REFUSES to execute (typed
 *   `runner-unavailable`), it never runs open.
 *
 *   METERED BREAKER — `limits.cpuMs` in the isolate (throws on breach), the
 *   wall-clock race in the parent; both recorded in the outcome. Trip ⇒ the
 *   whole run fails, never a partial verdict.
 *
 * FEATURE DETECTION. The Worker Loader binding is an open-beta, paid-plan
 * capability, ENABLED in `wrangler.jsonc` since the 2026-08-08 account
 * enrollment (SUITE_LOADER + the SuiteGateway loopback outbound) — but
 * `worker.ts` still wires this runner ONLY when `env.SUITE_LOADER` exists,
 * so a config rollback keeps every deploy valid.
 * Anywhere the binding — or the outbound gateway —
 * is absent, the runner is `unavailableExecRunner(...)`: a card that declares
 * `runner: "api.qa/vitest@1"` then FAILS with the reason named (the same
 * direction the ratified unknown-runner rule already gives an older
 * verifier), never a crash, never a silent pass.
 */

import {
  EXEC_CPU_MS,
  EXEC_WALL_MS,
  createGatedFetch,
  foldRunOutcome,
  suiteEnvSource,
  vitestShimSource,
  type ExecRunOutcome,
  type ExecRunRequest,
  type ExecSuiteRunner,
  type ExecTestResult,
  type GateViolation,
  validateDialectSource,
} from './dialect.js'
import { canonicalJson, sha256Hex } from '../digest.js'
import { VITEST_SUBSET_SOURCE } from './vitest-subset-source.js'

/**
 * The harness revision folded into the isolate id: bump when the subset
 * harness bytes change semantics, so a warm isolate can never run a suite
 * against a stale harness.
 */
export const HARNESS_VERSION = 'vitest-subset@1'

/** The pinned runtime the isolate runs under — api.qa's constant, never the card's. */
export const EXEC_COMPATIBILITY_DATE = '2026-07-01'

/** The registry key the hosted module map uses (one run per isolate invocation). */
const HOSTED_RUN_ID = 'hosted'

// ---------------------------------------------------------------------------
// Structural types for the (beta) Worker Loader binding — kept local so the
// repo compiles without @cloudflare/workers-types for a beta surface.
// ---------------------------------------------------------------------------

export interface WorkerCodeLike {
  compatibilityDate: string
  mainModule: string
  modules: Record<string, { js: string }>
  env: Record<string, never>
  globalOutbound: unknown
  limits: { cpuMs: number }
}

export interface WorkerStubLike {
  getEntrypoint(): { fetch(url: string, init?: RequestInit): Promise<Response> }
}

export interface WorkerLoaderLike {
  get(id: string, getCode: () => Promise<WorkerCodeLike> | WorkerCodeLike): WorkerStubLike
}

// ---------------------------------------------------------------------------
// The typed absent-capability runner
// ---------------------------------------------------------------------------

export const RUNNER_UNAVAILABLE_NO_BINDING =
  'runner-unavailable: the api.qa/vitest@1 execution capability is not provisioned on this deployment ' +
  '(no Worker Loader binding). The card declares an executable suite this verifier cannot run, which ' +
  'fails by the same rule an unknown runner does — never a crash, never a silent pass.'

export const RUNNER_UNAVAILABLE_NO_OUTBOUND =
  'runner-unavailable: the Worker Loader binding is present but no outbound egress gateway is bound — ' +
  'running would inherit the verifier\'s own network access, which the A.8.6.3 floor forbids. Refusing to run open.'

/** A runner that always reports the capability absent, by a fixed named reason. */
export function unavailableExecRunner(reason: string = RUNNER_UNAVAILABLE_NO_BINDING): ExecSuiteRunner {
  return {
    run(): Promise<ExecRunOutcome> {
      return Promise.resolve({ status: 'runner-unavailable', reason })
    },
  }
}

// ---------------------------------------------------------------------------
// The parent-side egress gateway — the floor, applied where the parent owns it
// ---------------------------------------------------------------------------

/**
 * THE CONNECTION BUDGET (ax: burst-vs-sibling isolation). A workerd isolate
 * may hold only ~6 simultaneous open connections; past the budget the runtime
 * force-closes the least-recently-used open response body, which surfaces to
 * whoever was reading it as "Response closed due to connection limit". A suite
 * test that BURSTS concurrent fetches (a 429 rate-limit test firing dozens of
 * requests, bodies never read) would otherwise exhaust the budget and corrupt
 * a SIBLING test's plain GET-and-parse mid-read — the verdict would then
 * reflect the runner's plumbing, not the target's behavior. Two guards, both
 * applied per isolate AND at the parent gateway:
 *
 *   1. A SEMAPHORE bounds in-flight fetches to EXEC_MAX_CONCURRENT_FETCHES
 *      (headroom under the budget); excess fetches QUEUE, they are never
 *      refused — the suite's assertions see the same statuses/bodies, only
 *      the wire-level concurrency is shaped.
 *   2. Every non-stream response body is FULLY BUFFERED while the slot is
 *      held (`bufferResponse`), so an unread body can never pin a connection
 *      after its fetch resolves. `text/event-stream` responses pass through
 *      as live streams (buffering one would hang until the wall breaker) and
 *      release their slot on arrival.
 *
 * Neither guard changes what a suite test can assert: status, statusText,
 * headers, url, and body bytes are preserved verbatim.
 */
export const EXEC_MAX_CONCURRENT_FETCHES = 5

/** A tiny FIFO semaphore bounding concurrent in-flight fetches. */
export interface FetchLimiter {
  acquire(): Promise<void>
  release(): void
}

export function createFetchLimiter(max: number = EXEC_MAX_CONCURRENT_FETCHES): FetchLimiter {
  let inFlight = 0
  const waiters: Array<() => void> = []
  return {
    acquire(): Promise<void> {
      if (inFlight < max) {
        inFlight += 1
        return Promise.resolve()
      }
      return new Promise((resolve) => waiters.push(resolve))
    },
    release(): void {
      const next = waiters.shift()
      if (next !== undefined) next() // the slot transfers; inFlight is unchanged
      else inFlight -= 1
    },
  }
}

/** Statuses the Response constructor refuses a body for (RFC 9110 null-body). */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304])

/**
 * Read a response FULLY into memory and hand back a memory-backed equivalent
 * — same status, statusText, headers, url, and body bytes — so the underlying
 * connection is consumed and closed the moment the fetch resolves, whether or
 * not the suite ever reads the body. `text/event-stream` responses are
 * returned untouched (a live stream must stay live). This is the half of the
 * connection-budget guard that makes an UNREAD body harmless.
 */
export async function bufferResponse(res: Response): Promise<Response> {
  const ctype = (res.headers.get('content-type') ?? '').toLowerCase()
  if (ctype.includes('text/event-stream')) return res
  if (res.body === null) return res
  const buf = await res.arrayBuffer()
  const out = new Response(NULL_BODY_STATUSES.has(res.status) ? null : buf, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  })
  try {
    Object.defineProperty(out, 'url', { value: res.url })
  } catch {
    // A runtime with a non-configurable url getter keeps its own value.
  }
  return out
}

/**
 * Marker header stamped on every gateway-refused response: `"violation"` when
 * the floor/verb gate refused (a `GateViolation` was recorded), `"error"` when
 * the egress attempt failed for a non-gate reason (unroutable, too many
 * redirects). The value is a FLAG only — the reason travels in the JSON body,
 * because header values cannot carry the reasons' full character set. The
 * isolate entry's fetch wrapper reads this marker to re-throw with the reason
 * (local-parity throw semantics) and, on `"violation"`, to record the refusal
 * in the run's own violation list.
 */
export const GATEWAY_MARKER_HEADER = 'x-apiqa-gateway'

/**
 * Handle ONE outbound request delivered by the isolate's `globalOutbound`.
 * Reuses the SAME gated fetch the local runner uses (`createGatedFetch`), so
 * the floor and the manual per-hop redirect re-check cannot drift between
 * hosts. The eventual gateway entrypoint (deploy-time, beta account) is a
 * thin wrapper over this function; the floor logic lives HERE, unit-tested.
 *
 * What this function itself guarantees on a refusal: the request is NOT
 * forwarded, the refusal is recorded in the caller-owned `opts.violations`
 * sink (out-of-band — isolate code can never reach it), and the 403 handed
 * back to the isolate carries the `GATEWAY_MARKER_HEADER`. It does NOT, by
 * itself, fail the run: the run-level fail-closed verdict is enforced by
 * `workerLoaderExecRunner`, which drains the sink after the isolate returns
 * and folds it into the outcome — so a suite that catches the re-thrown
 * refusal (or absorbs the 403) still fails. Call this through
 * `createOutboundGateway` so the sink actually reaches the runner; with no
 * sink wired, the marker + the entry wrapper's in-isolate record are the only
 * channels, which is NOT sufficient for the attested path.
 */
export async function gatewayFetch(
  request: Request,
  realFetch: (url: string, init?: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
  opts: { sandbox?: boolean; violations?: GateViolation[]; limiter?: FetchLimiter } = {},
): Promise<Response> {
  const violations = opts.violations ?? []
  const before = violations.length
  const gated = createGatedFetch({ realFetch, sandbox: opts.sandbox ?? true, violations })
  // The connection-budget guard, parent side: bound in-flight upstream
  // fetches and consume every non-stream body while the slot is held — a
  // suite burst can queue here, it can never pin unread upstream connections
  // against the parent isolate's budget (see EXEC_MAX_CONCURRENT_FETCHES).
  if (opts.limiter !== undefined) await opts.limiter.acquire()
  try {
    const headers: Record<string, string> = {}
    request.headers.forEach((v, k) => {
      headers[k] = v
    })
    const res = await gated(request.url, {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text(),
    })
    return await bufferResponse(res)
  } catch (err) {
    return new Response(
      JSON.stringify({ type: 'BLOCKED', reason: err instanceof Error ? err.message : String(err) }),
      {
        status: 403,
        headers: {
          'content-type': 'application/json',
          [GATEWAY_MARKER_HEADER]: violations.length > before ? 'violation' : 'error',
        },
      },
    )
  } finally {
    opts.limiter?.release()
  }
}

/**
 * A parent-owned egress gateway INSTANCE: `fetch` is the `globalOutbound`
 * delivery handler (the floor, per request and per redirect hop), and
 * `drainViolations` hands the out-of-band refusal record to the runner and
 * clears it. This pairing is the A.8.6.3 fail-closed spine of the hosted
 * path: the record lives in PARENT memory, so nothing suite code does inside
 * the isolate — catching, patching globals, forging the response body — can
 * erase it. Prefer one instance per run; a gateway shared across concurrent
 * runs can only over-attribute a violation, which errs in the CLOSED
 * direction (a run may be failed by a neighbour's refusal, never passed by
 * one). At deploy time this is exposed from a same-isolate loopback
 * entrypoint (`SuiteGateway`, src/exec/gateway.ts — the SUITE_OUTBOUND
 * service binding) so the runner can actually drain it.
 */
export function createOutboundGateway(
  realFetch?: (url: string, init?: RequestInit) => Promise<Response>,
  opts: { sandbox?: boolean } = {},
): OutboundGatewayLike {
  const violations: GateViolation[] = []
  // ONE limiter per gateway instance: the module-level deploy gateway is
  // shared across concurrent runs, so this bound is what actually protects
  // the parent isolate's connection budget from ANY combination of suites.
  const limiter = createFetchLimiter()
  return {
    fetch: (request: Request) => gatewayFetch(request, realFetch, { ...opts, violations, limiter }),
    drainViolations: () => violations.splice(0, violations.length),
  }
}

/** The gateway shape the runner can drain the out-of-band record from. */
export interface OutboundGatewayLike {
  fetch(request: Request): Promise<Response>
  drainViolations(): GateViolation[] | Promise<GateViolation[]>
}

// ---------------------------------------------------------------------------
// WorkerCode assembly
// ---------------------------------------------------------------------------

/**
 * The generated isolate ENTRY — orchestration only: create the one shared
 * harness, seed `Math.random` from the harness's own generator, wrap the
 * (already gateway-brokered) global fetch with the A.8.6.4 verb gate and the
 * gateway-marker re-throw (a floor refusal surfaces as the SAME throw the
 * local gated fetch gives, recorded in the run's violation list),
 * install the document-form globals, instantiate the pinned module(s), run,
 * and return the raw results as the Response body. The verdict is computed by
 * the PARENT (`foldRunOutcome`) — the isolate returns events, never "passed".
 */
export function entrySource(req: ExecRunRequest): string {
  const hasModule = req.artifactKind === 'document' && typeof req.moduleSource === 'string'
  return `import { createHarness, seededRandom, SUBSET_GLOBALS } from './harness.mjs'
import * as SHIM from 'vitest'

const SEED = ${JSON.stringify(req.seed)}
const SANDBOX = ${JSON.stringify(req.sandbox)}
const DOCUMENT = ${JSON.stringify(req.artifactKind === 'document')}
const HAS_MODULE = ${JSON.stringify(hasModule)}
const EXPORT_NAME = ${JSON.stringify(req.exportName ?? null)}
const MARKER = ${JSON.stringify(GATEWAY_MARKER_HEADER)}
const MAX_CONCURRENT_FETCHES = ${JSON.stringify(EXEC_MAX_CONCURRENT_FETCHES)}

// Captured at entry evaluation — BEFORE any suite byte runs — so suite code
// patching Response/JSON cannot forge the body the parent folds. (The
// authoritative fail-closed record is the parent-side gateway sink anyway;
// this keeps the in-isolate channel honest too.)
const RESPOND = ((R, S) => (data, status = 200) => new R(S(data), { status, headers: { 'content-type': 'application/json' } }))(Response, JSON.stringify)

// An isolate can receive another fetch while the first is awaiting I/O. The
// shim delegates through one global registry, so only one run may own it.
let busy = false
const globals = ['fetch', '__APIQA_VITEST_RUNS__', ...(DOCUMENT ? SUBSET_GLOBALS : [])]

export default {
  async fetch() {
    if (busy) return RESPOND({ busy: true }, 409)
    const saved = globals.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
    const random = Math.random
    busy = true
    try {
      return await suite.fetch()
    } finally {
      Math.random = random
      for (const [name, descriptor] of saved) {
        if (descriptor === undefined) delete globalThis[name]
        else Object.defineProperty(globalThis, name, descriptor)
      }
      busy = false
    }
  }
}

const suite = {
  async fetch() {
    const violations = []
    const harness = createHarness()
    globalThis[${JSON.stringify('__APIQA_VITEST_RUNS__')}] = { [${JSON.stringify(HOSTED_RUN_ID)}]: { api: harness.api } }
    Math.random = seededRandom(SEED)
    const realFetch = globalThis.fetch.bind(globalThis)
    // THE CONNECTION-BUDGET GUARD, isolate side: workerd holds ~6 simultaneous
    // connections and force-closes the least-recently-used open body past the
    // budget — so a test bursting concurrent fetches (bodies never read) must
    // not be able to truncate a SIBLING test's response mid-parse. In-flight
    // fetches are bounded by a FIFO semaphore (excess QUEUES, nothing is
    // refused), and every non-stream body is fully buffered while the slot is
    // held, so an unread response can never pin a connection. Event streams
    // pass through live. Status/headers/url/bytes are preserved verbatim —
    // the suite's assertions are untouched, only wire concurrency is shaped.
    let inFlightFetches = 0
    const fetchWaiters = []
    const acquireFetchSlot = () => {
      if (inFlightFetches < MAX_CONCURRENT_FETCHES) {
        inFlightFetches += 1
        return Promise.resolve()
      }
      return new Promise((resolve) => fetchWaiters.push(resolve))
    }
    const releaseFetchSlot = () => {
      const next = fetchWaiters.shift()
      if (next !== undefined) next()
      else inFlightFetches -= 1
    }
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : String(input && input.url ? input.url : input)
      const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD' && !SANDBOX) {
        const reason = method + ' ' + url + ' refused: mutating verbs are permitted only against an environment the pinned suite itself declares "sandbox": true (A.8.6.4)'
        violations.push({ url, reason })
        throw new Error(reason)
      }
      await acquireFetchSlot()
      try {
        const res = await realFetch(input, init)
        const ctype = (res.headers.get('content-type') || '').toLowerCase()
        // A live event stream stays live (buffering would hang to the wall
        // breaker); its slot frees on arrival, the stream itself rides on.
        if (ctype.indexOf('text/event-stream') !== -1) return res
        const buf = res.body === null ? null : await res.arrayBuffer()
        // Every egress rides globalOutbound = the parent gateway; a marked 403
        // is the gateway's refusal. Record it (violation ⇒ fails the run even
        // if caught) and THROW — the same shape the local gated fetch gives.
        if (res.status === 403) {
          const marker = res.headers.get(MARKER)
          if (marker !== null) {
            let reason = 'refused by the egress gateway'
            try {
              const body = JSON.parse(new TextDecoder().decode(buf))
              if (body && typeof body.reason === 'string') reason = body.reason
            } catch {}
            if (marker === 'violation') violations.push({ url, reason })
            throw new Error(reason)
          }
        }
        const nullBody = res.status === 101 || res.status === 204 || res.status === 205 || res.status === 304
        const out = new Response(nullBody ? null : buf, { status: res.status, statusText: res.statusText, headers: res.headers })
        try { Object.defineProperty(out, 'url', { value: res.url }) } catch {}
        return out
      } finally {
        releaseFetchSlot()
      }
    }
    try {
      // Globals go through the shim (call-time delegation to THIS run's
      // harness + top-level recording), never the harness api directly: a
      // warm isolate re-uses the evaluated suite module, so registrations
      // must be replayable.
      if (DOCUMENT) for (const n of SUBSET_GLOBALS) globalThis[n] = SHIM[n]
      if (HAS_MODULE) await import('./suite-module-impl.mjs')
      const ns = await import('./suite-tests.mjs')
      // Seal the first import's registrations or replay them on a warm run.
      // The named export runs once each time, outside that recording window.
      SHIM.__finishImport()
      if (EXPORT_NAME !== null) {
        const fn = ns[EXPORT_NAME]
        if (typeof fn !== 'function') throw new Error('the card names export "' + EXPORT_NAME + '", but the pinned module has no such function export')
        await fn()
      }
      const { registered, results } = await harness.run()
      return RESPOND({ registered, results, violations })
    } catch (err) {
      return RESPOND({ error: err instanceof Error ? err.message : String(err), violations })
    }
  }
}
`
}

/**
 * Assemble the isolate's module map + posture. Exported so tests pin the
 * invariants without a loader: `env` is EMPTY, `globalOutbound` is set, the
 * harness bytes are `VITEST_SUBSET_SOURCE` verbatim, the compat date is the
 * verifier's pinned constant.
 */
export function buildWorkerCode(req: ExecRunRequest, outbound: unknown): WorkerCodeLike {
  const hasModule = req.artifactKind === 'document' && typeof req.moduleSource === 'string'
  const modules: Record<string, { js: string }> = {
    'entry.mjs': { js: entrySource(req) },
    './harness.mjs': { js: VITEST_SUBSET_SOURCE },
    // The closed specifiers resolve NATIVELY in the isolate's module map — no
    // rewriting of the pinned bytes, ever.
    vitest: { js: vitestShimSource(HOSTED_RUN_ID, true) },
    'suite:env': { js: suiteEnvSource(req) },
    './suite-tests.mjs': { js: req.testsSource },
  }
  if (hasModule) {
    modules['./suite-module-impl.mjs'] = { js: req.moduleSource! }
    modules['suite:module'] = { js: `export * from './suite-module-impl.mjs'\n` }
  }
  return {
    compatibilityDate: EXEC_COMPATIBILITY_DATE,
    mainModule: 'entry.mjs',
    modules,
    env: {},
    globalOutbound: outbound,
    limits: { cpuMs: req.limits?.cpuMs ?? EXEC_CPU_MS },
  }
}

/**
 * The loader id for one assembled program. The platform skips the code
 * callback while an id is warm, so anything the callback returns that the id
 * does not cover is silently the FIRST caller's. Hence: a full SHA-256 over
 * the whole `WorkerCode`, by construction, not a list of fields to keep in
 * step. `globalOutbound` is the one exclusion — a live binding with no bytes
 * to hash, and the same one for every run of a deployment; a per-run or
 * per-tenant outbound would have to be named in the id too.
 *
 * The seed is compiled in and fresh per attested run, so each such run is its
 * own program: one billed program and one cold load per run.
 */
export async function loaderProgramId(code: WorkerCodeLike, digest?: string): Promise<string> {
  const { globalOutbound: _binding, ...content } = code
  return `vitest1:${digest ?? 'inline'}:${HARNESS_VERSION}:${await sha256Hex(canonicalJson(content))}`
}

// ---------------------------------------------------------------------------
// The hosted runner
// ---------------------------------------------------------------------------

export interface WorkerLoaderRunnerOpts {
  /**
   * The service stub / entrypoint every isolate fetch is delivered to
   * (`globalOutbound`). REQUIRED to execute: absent ⇒ typed
   * `runner-unavailable`, because an unspecified outbound would inherit the
   * verifier's own network access.
   */
  outbound?: unknown
  /**
   * Drain the PARENT-SIDE violation record after the isolate returns — the
   * out-of-band half of A.8.6.3 fail-closed totality: a floor refusal
   * recorded here fails the run no matter what the suite caught, forged, or
   * suppressed inside the isolate. Defaults to `outbound.drainViolations`
   * when the outbound is an `OutboundGatewayLike`. When a drain exists but
   * THROWS, the run fails closed (the record could not be consulted).
   */
  drainViolations?: () => GateViolation[] | Promise<GateViolation[]>
}

/** The named fail-closed reason when the parent-side record cannot be read. */
export const GATEWAY_RECORD_UNREADABLE =
  "the egress gateway's out-of-band violation record could not be read after the run — failing closed: " +
  'without the record, a floor refusal could have been swallowed inside the isolate (A.8.6.3)'

function hasDrain(x: unknown): x is OutboundGatewayLike {
  return (
    typeof x === 'object' && x !== null && typeof (x as Record<string, unknown>).drainViolations === 'function'
  )
}

export function workerLoaderExecRunner(
  loader: WorkerLoaderLike,
  opts: WorkerLoaderRunnerOpts = {},
): ExecSuiteRunner {
  return {
    async run(req: ExecRunRequest): Promise<ExecRunOutcome> {
      if (opts.outbound === undefined || opts.outbound === null) {
        return { status: 'runner-unavailable', reason: RUNNER_UNAVAILABLE_NO_OUTBOUND }
      }

      // The out-of-band record's drain seam: explicit, or the gateway's own.
      const drainFn =
        opts.drainViolations ?? (hasDrain(opts.outbound) ? () => (opts.outbound as OutboundGatewayLike).drainViolations() : undefined)
      const drainParentViolations = async (): Promise<GateViolation[] | 'unreadable'> => {
        if (drainFn === undefined) return []
        try {
          return await drainFn()
        } catch {
          return 'unreadable'
        }
      }

      // The SAME shared validation the local runner runs — a subset violation
      // is refused before an isolate exists (and identically in both hosts).
      const hasModule = req.artifactKind === 'document' && typeof req.moduleSource === 'string'
      if (hasModule) {
        const v = validateDialectSource(req.moduleSource!, {
          allowSuiteModule: false,
          what: 'the suite document `module` member',
        })
        if (!v.ok) return { status: 'failed', reason: v.problem }
      }
      const tv = validateDialectSource(req.testsSource, {
        allowSuiteModule: hasModule,
        what: req.artifactKind === 'document' ? 'the suite document `tests` member' : 'the pinned module artifact',
      })
      if (!tv.ok) return { status: 'failed', reason: tv.problem }

      const wallMs = req.limits?.wallMs ?? EXEC_WALL_MS
      const cpuMs = req.limits?.cpuMs ?? EXEC_CPU_MS
      const appliedLimits = { wallMs, cpuMs }
      const started = Date.now()

      try {
        const code = buildWorkerCode(req, opts.outbound)
        const stub = loader.get(await loaderProgramId(code, req.digest), () => code)

        let timer: ReturnType<typeof setTimeout> | undefined
        const breaker = new Promise<'breaker'>((resolve) => {
          timer = setTimeout(() => resolve('breaker'), wallMs)
        })
        const raced = await Promise.race([
          stub.getEntrypoint().fetch('https://run/'),
          breaker,
        ]).finally(() => clearTimeout(timer))
        if (raced === 'breaker') {
          // Drain (and discard) so a shared gateway cannot carry this run's
          // refusals into a later run's record; the trip already fails this one.
          await drainParentViolations()
          return {
            status: 'failed',
            reason:
              `circuit breaker tripped: the run exceeded ${wallMs} ms wall-clock (applied limits ` +
              `${wallMs} ms wall / ${cpuMs} ms CPU) — a tripped breaker fails the run, never a partial verdict (A.8.6.3)`,
          }
        }
        const body = (await raced.json()) as {
          busy?: boolean
          registered?: number
          results?: ExecTestResult[]
          violations?: GateViolation[]
          error?: string
        }
        // A rejected overlap never ran. Leave the gateway record for the
        // active invocation, which is still awaiting its own result.
        if (raced.status === 409 && body.busy === true) {
          return { status: 'failed', reason: 'the Worker Loader isolate is busy running this suite; retry after the active run finishes' }
        }
        // The PARENT-SIDE record outranks anything the isolate reported: it is
        // the record suite code can never reach. Unreadable ⇒ fail closed.
        const parentViolations = await drainParentViolations()
        if (parentViolations === 'unreadable') {
          return { status: 'failed', reason: GATEWAY_RECORD_UNREADABLE }
        }
        if (typeof body.error === 'string') {
          const floored = parentViolations[0] ?? body.violations?.[0]
          return {
            status: 'failed',
            reason: floored !== undefined ? floored.reason : `the suite failed to instantiate or register: ${body.error}`,
          }
        }
        return foldRunOutcome(
          {
            registered: body.registered ?? 0,
            results: body.results ?? [],
            violations: [...parentViolations, ...(body.violations ?? [])],
          },
          req,
          appliedLimits,
          Date.now() - started,
          null, // consumed CPU: surfaced by the platform's limits API when enrolled; recorded null until then
        )
      } catch (err) {
        // Even a crashed exchange consults the out-of-band record first: a
        // floor refusal that crashed the run still surfaces BY NAME.
        const parentViolations = await drainParentViolations()
        if (parentViolations !== 'unreadable' && parentViolations[0] !== undefined) {
          return { status: 'failed', reason: parentViolations[0].reason }
        }
        return {
          status: 'failed',
          reason: `the Worker Loader run failed: ${err instanceof Error ? err.message : String(err)}`,
        }
      }
    },
  }
}
