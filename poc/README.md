# PoC — dynamic worker code execution with a vitest-compatible API

**Issue:** StartupsStudio/studio#32 · **Branch:** `poc/dynamic-vitest-workers` · **Date:** 2026-08-23

## TL;DR

The architecture question of #32 is already answered — and largely already
built — in this repo. api.qa's `api.qa/vitest@1` executable-suite dialect
(AXP A.8.6, `src/exec/`) runs dynamically-supplied vitest-style test code in
**Cloudflare Dynamic Worker Loader isolates** and is **live in production**
(`curl 'https://api.qa/health?exec=1'` → `{"exec":{"status":"ran","available":true}}`).
This PoC adds the thin missing face the issue asks for — *accept raw test
source via HTTP or file → execute isolated → return structured results* — as
three runnable mounts over the existing exec modules, and it verified all of
them end-to-end (transcripts below).

## Options investigated

| Option | Verdict |
| --- | --- |
| **Dynamic Worker Loaders** (`worker_loaders` binding) | **Chosen.** Parent worker spawns isolates loading arbitrary source at runtime; parent controls the module map, `env`, `globalOutbound` (all egress brokered), and `limits` (cpuMs). Open beta on paid plans since 2026-04; **this account enrolled 2026-08-08** (main `wrangler.jsonc`, SUITE_LOADER); works in local `wrangler dev`/workerd with no gate. Priced $0.002/unique-worker/day + standard CPU. |
| Workers for Platforms (dispatch namespaces) | Heavier: per-tenant *deployed* user workers via API upload — a deploy step per suite, separate billing/namespace plumbing. Right for long-lived tenant apps (relevant to apps.ax), wrong grain for run-a-suite-now; no `getCode`-per-request module map. |
| Self-hosted workerd | Same isolation model but self-operated fleet + patching burden; forfeits Cloudflare's layered hardening (MPK, tenant cordoning, fast V8 patching). No reason when the managed binding exists. |
| isolated-vm / node:vm / SES | Node-process-based; weaker blast-radius story, no platform egress brokering, and api.qa has no Node host in production. Kept only as the *dev-parity* local runner (which instead uses real ES `data:` imports + a gated fetch — same bytes, same gates, no vm hacks). |
| Real vitest in the sandbox (`@cloudflare/vitest-pool-workers`) | Runs vitest *under a Node-side orchestrator pool* — an architecture that needs a Node host next to workerd. Used by suite **authors** locally; inside the isolate api.qa ships its own ~400-line vitest-subset harness instead (`src/exec/vitest-subset.mjs`), byte-identical in both hosts. |

## What this PoC adds (all reusing `src/exec/*` production modules)

- **`poc/run-file.mjs`** — file path: `node poc/run-file.mjs <suite.mjs>` →
  ExecRunOutcome JSON (localExecRunner; same validation/floor/fold as hosted).
- **`poc/server.mjs`** — HTTP path, Node host: `POST /run` with raw JS or JSON
  `{source,…}` → outcome JSON.
- **`poc/worker.ts` + `poc/wrangler.jsonc`** — HTTP path, **Workers-grade**:
  `npx wrangler dev -c poc/wrangler.jsonc --port 8124`, then
  `curl -X POST localhost:8124/run --data-binary @suite.mjs`. Each request
  hashes the source and spawns a **fresh Worker Loader isolate** via
  `workerLoaderExecRunner` with the loopback `PocGateway` egress entrypoint.
- **`poc/sample-suite.mjs`** (5 passing tests: globals, `suite:env`, seeded
  PRNG, resolves/rejects, nested describe) and
  **`poc/sample-suite-floor.mjs`** (hostile: SSRFs the metadata IP and
  swallows the error — the run must still fail).

### Verified transcripts (2026-08-23, wrangler 4.125.0, local workerd)

| Case | Result |
| --- | --- |
| POST sample suite → isolate | `status:"ran"`, 5/5 pass, per-test `{name,status,durationMs}` |
| Same bytes again | fresh isolate (content-hash + nonce id), 5/5 again |
| Failing assertion | `status:"ran"`, test `fail` with `reason:"toBe: expected 1 to be 2 (Object.is)"` |
| SSRF caught in-suite | run `failed`: "fetch toward http://169.254.169.254/… refused by the network floor" — out-of-band parent sink outranks the swallow |
| Brokered egress | `fetch(origin+"/health")` to https://api.qa through the gateway: pass, 149 ms |
| `import "node:fs"` | refused **before instantiation**: outside the closed import surface |
| Empty registration | `failed`: non-vacuity — an all-of-nothing is refused |

One real footgun found and fixed while building: the loader id is
content-derived (`vitest1:<digest>:<harness>`); a caller that omits `digest`
warm-reuses one isolate for *different* bytes and the spent module
registration yields 0 tests. The PoC worker hashes the source and appends a
nonce per run.

## Isolation / limits model (as enforced by `src/exec/`)

- **V8 isolate per suite** (Worker Loader), id = content hash; no state
  survives a run; the result crosses the boundary once, as the entry Response.
- **Zero ambient authority:** isolate `env` is `{}` — no secrets, KV, DOs, or
  loader recursion (unit-pinned). Run context (origin/vars/seed/sandbox)
  travels as the generated `suite:env` *module*, not a binding.
- **All egress brokered:** `globalOutbound` is mandatory (absent ⇒ typed
  `runner-unavailable`, never runs open). The gateway floors every request
  and every redirect hop — metadata, link-local, loopback, RFC1918, CGNAT,
  ULA, estate-internal refused; every other public destination permitted.
  Mutating verbs only when the environment declares `sandbox:true`.
  Refusals are recorded in a **parent-owned sink** drained after the run —
  catching the throw inside the isolate cannot un-fail the run.
- **Limits:** `cpuMs` 60 000 in-isolate (throws on breach), 300 000 ms wall
  breaker parent-side, ≤1000 registered tests, 4 MiB module / 4 MiB output
  caps, ≤5 concurrent fetches (semaphore + full body buffering), ≤5 redirect
  hops. Every breach **fails by a named reason — never truncates, never
  silently passes**; a zero-test run fails (non-vacuity).
- **Determinism:** `Math.random` seeded (mulberry32) from the run seed;
  verdict = pure fold over (digest, harness version, assertion results,
  violation record) computed by the **parent** — suite code never votes on
  its own outcome.

## vitest API surface — supported vs not

**Supported** (as globals — vitest `globals:true` posture — *and* via
`import { … } from 'vitest'`, one implementation): `describe` (nestable),
`it` / `test` (async-aware), `expect` with `toBe toEqual toStrictEqual
toMatchObject toContain toContainEqual toHaveLength toHaveProperty toBeTruthy
toBeFalsy toBeNull toBeUndefined toBeDefined toBeNaN toBeInstanceOf
toBeGreaterThan[OrEqual] toBeLessThan[OrEqual] toBeCloseTo toMatch toThrow`,
`.not` over all matchers, and `await expect(p).resolves.* / .rejects.*`.
Closed extra imports: `suite:env` (origin/vars/seed/sandbox) and
`suite:module` (document form).

**Not supported — fails by name, never silently** (untrusted code in a
pinned, evidence-producing sandbox, not a Node test host):
- hooks (`beforeEach/afterEach/beforeAll/afterAll`) and `.only/.skip/.todo/
  .each/.concurrent` — not in the shipped subset (tests run sequentially in
  registration order; a typo'd/unknown matcher throws naming the property);
- snapshots (`toMatchSnapshot` & co.) — no snapshot store in an isolate;
- the entire `vi`/`jest` mocking surface + fake timers — `vi` is a poisoned
  proxy, any property access throws `vi.<symbol>`;
- `expect.extend` / custom matchers — an author matcher computes its own
  verdict, which the observe/judge split forbids;
- arbitrary imports, dynamic `import()`, `eval`, `new Function` — the import
  surface is closed; bundle everything else into the one pinned ES module.

## Pointers

- Design + spec: `docs/2026-08-08-executable-suites-worker-loader.md`, AXP A.8.6.
- Engine: `src/exec/dialect.ts` (validation, gated fetch, local runner, fold),
  `src/exec/runner.ts` (WorkerCode assembly, hosted runner, gateway),
  `src/exec/vitest-subset.mjs` (the harness both hosts execute byte-identically),
  `src/exec/gateway.ts` (deploy-time loopback entrypoint).
- Production mount: main `wrangler.jsonc` (`SUITE_LOADER` + `SUITE_OUTBOUND`),
  probe `GET /health?exec=1`.
