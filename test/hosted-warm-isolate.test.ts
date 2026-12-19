/**
 * A WARM Worker Loader isolate (same content-hash id → same evaluated module
 * graph) must run the suite again in full: an ES module evaluates once, so
 * the suite's top-level describe/it calls happen only on the first run —
 * the shim records them and the entry replays them into the new harness.
 * Before this, the second run of the same digest registered nothing and
 * capability coverage collapsed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildWorkerCode, createOutboundGateway, workerLoaderExecRunner, type WorkerLoaderLike } from '../src/exec/runner.js'
import type { ExecRunRequest } from '../src/exec/dialect.js'

const rewrite = (source: string, map: Record<string, string>) =>
  source
    .replace(/(\bfrom\s*|\bimport\s*)(["'])([^"']*)\2/g, (w, lead: string, q: string, spec: string) =>
      map[spec] === undefined ? w : `${lead}${q}${map[spec]}${q}`,
    )
    .replace(/\bimport\s*\(\s*(["'])([^"']*)\1\s*\)/g, (w, q: string, spec: string) =>
      map[spec] === undefined ? w : `import(${q}${map[spec]}${q})`,
    )
const dataUrl = (s: string) => `data:text/javascript;charset=utf-8,${encodeURIComponent(s).replace(/'/g, '%27').replace(/"/g, '%22')}`

/** Evaluate one entry without a loader that resets global state between calls. */
async function loadEntry(code: ReturnType<typeof buildWorkerCode>, id: string) {
  const mods = code.modules
  const map: Record<string, string> = {}
  for (const name of ['./harness.mjs', 'suite:env', 'vitest', './suite-tests.mjs', code.mainModule]) {
    map[name] = dataUrl(rewrite(mods[name]!.js, map) + `\n//# warm:${id}:${name}`)
  }
  return ((await import(/* @vite-ignore */ map[code.mainModule]!)) as { default: { fetch(): Promise<Response> } }).default
}

/**
 * A loader whose module graph is keyed by the loader id, exactly like the
 * platform: the same id gives back the SAME evaluated entry module, so the
 * second `fetch()` runs in a warm isolate.
 */
function warmLoader(gateway: { fetch(r: Request): Promise<Response> }): WorkerLoaderLike & { spins: number } {
  const entries = new Map<string, { fetch(): Promise<Response> }>()
  const self = {
    spins: 0,
    get: (id: string, getCode: Parameters<WorkerLoaderLike['get']>[1]) => ({
      getEntrypoint: () => ({
        fetch: async () => {
          let entry = entries.get(id)
          if (!entry) {
            self.spins += 1
            entry = await loadEntry(await getCode(), id)
            entries.set(id, entry)
          }
          const g = globalThis as Record<string, unknown>
          const saved = { fetch: g.fetch, random: Math.random, reg: g.__APIQA_VITEST_RUNS__ }
          const savedGlobals = Object.fromEntries(['describe', 'it', 'test', 'expect', 'vi'].map((n) => [n, g[n]]))
          g.fetch = (input: string | URL | Request, init?: RequestInit) => gateway.fetch(new Request(input, init))
          try {
            return await entry.fetch()
          } finally {
            g.fetch = saved.fetch
            Math.random = saved.random
            g.__APIQA_VITEST_RUNS__ = saved.reg
            for (const [n, v] of Object.entries(savedGlobals)) {
              if (v === undefined) delete g[n]
              else g[n] = v
            }
          }
        },
      }),
    }),
  }
  return self
}

const okFetch = async () => new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } })

const baseRequest = {
  origin: 'https://good.example',
  vars: {},
  environment: 'public',
  sandbox: false,
  seed: 7,
  declarativeRows: 0,
}

describe('a single loaded entry owns its globals only for the duration of a run', () => {
  const names = ['fetch', '__APIQA_VITEST_RUNS__', 'describe', 'it', 'test', 'expect', 'vi']
  const snapshot = () => names.map((n) => Object.getOwnPropertyDescriptor(globalThis, n))
  // Restore the test process only after assertions, including when a regression
  // leaves document globals installed on it.
  beforeEach(() => {
    const saved = snapshot()
    const random = Math.random
    return () => {
      Math.random = random
      names.forEach((n, i) => {
        const descriptor = saved[i]
        if (descriptor === undefined) delete (globalThis as Record<string, unknown>)[n]
        else Object.defineProperty(globalThis, n, descriptor)
      })
    }
  })

  it('refuses overlap during a suspended export, then accepts another warm run', async () => {
    const req: ExecRunRequest = {
      ...baseRequest,
      artifactKind: 'module',
      testsSource: `import { it, expect } from 'vitest'
import { origin } from 'suite:env'
it('top', () => expect(1).toBe(1))
export async function suite() {
  const response = await fetch(origin + '/register')
  it('named', () => expect(response.status).toBe(200))
}`,
      exportName: 'suite',
    }
    const entry = await loadEntry(buildWorkerCode(req, {}), 'overlap')
    const drain = vi.fn(() => [])
    const runner = workerLoaderExecRunner({ get: () => ({ getEntrypoint: () => entry }) }, { outbound: {}, drainViolations: drain })
    let entered!: () => void
    let resume!: () => void
    const pending = new Promise<void>((resolve) => { entered = resolve })
    const gate = new Promise<void>((resolve) => { resume = resolve })
    let calls = 0
    globalThis.fetch = async () => {
      if (++calls === 2) {
        entered()
        await gate
      }
      return okFetch()
    }
    const expected = {
      status: 'ran',
      registered: 2,
      results: [{ name: 'top', status: 'pass' }, { name: 'named', status: 'pass' }],
    }
    expect(await runner.run(req)).toMatchObject(expected)
    const active = runner.run(req)
    await pending
    const overlap = await runner.run(req).finally(resume)
    const drainsDuringOverlap = drain.mock.calls.length
    expect(await active).toMatchObject(expected)
    expect(overlap).toMatchObject({ status: 'failed', reason: expect.stringContaining('busy') })
    expect(drainsDuringOverlap).toBe(1)
    expect(await runner.run(req)).toMatchObject(expected)
    expect(calls).toBe(3)
    expect(drain).toHaveBeenCalledTimes(3)
  })

  it.each([false, true])('restores global values and missing properties after each document run (throws: %s)', async (fails) => {
    const req: ExecRunRequest = {
      ...baseRequest,
      artifactKind: 'document',
      testsSource: fails ? "throw new Error('import failed')" : "it('ok', () => expect(1).toBe(1))",
    }
    const entry = await loadEntry(buildWorkerCode(req, {}), 'restore-' + fails)
    const random = Math.random
    Object.assign(globalThis, { __APIQA_VITEST_RUNS__: { previous: true }, test: undefined, it: () => {} })
    const before = snapshot()
    for (let round = 0; round < 2; round++) {
      const body = await (await entry.fetch()).json()
      expect(body).toMatchObject(fails ? { error: 'import failed' } : { registered: 1, results: [{ name: 'ok', status: 'pass' }] })
      expect(snapshot()).toStrictEqual(before)
      expect(Math.random).toBe(random)
    }
  })
})

const suites: Array<[ExecRunRequest['artifactKind'], string, number]> = [
  [
    'module',
    `import { describe, it, expect } from 'vitest'
import { origin } from 'suite:env'
describe('status', () => {
  it('answers', async () => { const r = await fetch(origin + '/api/status'); expect(r.status).toBe(200) })
  it('nested twice', () => { expect(1).toBe(1) })
})
it('top-level', () => { expect('a').toBe('a') })`,
    3,
  ],
  [
    'document',
    `describe('status', () => {
  it('answers', async () => { const r = await fetch(origin + '/api/status'); expect(r.status).toBe(200) })
})
test('top-level test alias', () => { expect(2).toBe(2) })
import { origin } from 'suite:env'`,
    2,
  ],
]

describe('warm isolate reuse re-registers the whole suite', () => {
  for (const [artifactKind, testsSource, count] of suites) {
    it(`${artifactKind} form`, async () => {
      const gateway = createOutboundGateway(okFetch)
      const loader = warmLoader(gateway)
      const runner = workerLoaderExecRunner(loader, { outbound: gateway })
      const req: ExecRunRequest = {
        artifactKind,
        testsSource,
        origin: 'https://good.example',
        vars: {},
        environment: 'public',
        sandbox: false,
        seed: 7,
        declarativeRows: 0,
        digest: `sha256:${artifactKind}`,
      }
      const first = await runner.run(req)
      const second = await runner.run(req)
      const third = await runner.run(req)
      expect(loader.spins).toBe(1)
      for (const out of [first, second, third]) {
        expect(out.status).toBe('ran')
        if (out.status !== 'ran') return
        expect(out.results.map((r) => `${r.name}:${r.status}`)).toEqual(first.status === 'ran' ? first.results.map((r) => `${r.name}:${r.status}`) : [])
        expect(out.results.every((r) => r.status === 'pass')).toBe(true)
      }
      expect(first.status === 'ran' && first.results.length).toBe(count)
    })
  }

  it('replays only module-level registrations and calls the named export once per run', async () => {
    const calls: string[] = []
    const gateway = createOutboundGateway(async (url) => {
      calls.push(url)
      return okFetch()
    })
    const loader = warmLoader(gateway)
    const runner = workerLoaderExecRunner(loader, { outbound: gateway })
    const req: ExecRunRequest = {
      artifactKind: 'module',
      testsSource: `import { describe, it, expect } from 'vitest'
import { origin, seed } from 'suite:env'
describe('top', () => it('seed ' + seed, () => expect(seed).toBeGreaterThan(0)))
export async function suite() {
  const response = await fetch(origin + '/register/' + seed)
  it('export', () => expect(response.status).toBe(200))
}`,
      exportName: 'suite',
      origin: 'https://good.example',
      vars: {},
      environment: 'public',
      sandbox: false,
      seed: 7,
      declarativeRows: 0,
      digest: 'sha256:mixed',
    }
    for (const n of [1, 2, 3]) {
      const out = await runner.run(req)
      expect(out).toMatchObject({
        status: 'ran',
        registered: 2,
        results: [{ name: 'top > seed 7', status: 'pass' }, { name: 'export', status: 'pass' }],
      })
      expect(calls).toHaveLength(n)
    }
    expect(loader.spins).toBe(1)
    // The seed is part of the compiled program, even for the same digest.
    expect(await runner.run({ ...req, seed: 8 })).toMatchObject({
      status: 'ran',
      registered: 2,
      results: [{ name: 'top > seed 8', status: 'pass' }, { name: 'export', status: 'pass' }],
    })
    expect(calls.map((url) => new URL(url).pathname)).toEqual(['/register/7', '/register/7', '/register/7', '/register/8'])
    expect(loader.spins).toBe(2)
  })
})
