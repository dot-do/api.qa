/**
 * THE LOADER ID COVERS EVERYTHING THE LOADED PROGRAM CONTAINS.
 *
 * The Worker Loader caches an isolate by id and skips the code callback while
 * it is warm. `buildWorkerCode` compiles the graded target's origin, vars,
 * seed and sandbox flag INTO the modules, so two targets that pin the same
 * suite bytes are two different programs. When the id named only the suite
 * digest, the second target ran inside the first one's program.
 *
 * `keyedLoader` models the platform's cache: same id ⇒ the SAME evaluated
 * module graph, and the second caller's `getCode` is never called.
 */
import { describe, expect, it } from 'vitest'
import { createOutboundGateway, workerLoaderExecRunner, type WorkerLoaderLike } from '../src/exec/runner.js'
import type { ExecRunRequest } from '../src/exec/dialect.js'

const dataUrl = (source: string): string =>
  `data:text/javascript;charset=utf-8,${encodeURIComponent(source).replace(/'/g, '%27')}`

/** Point static and dynamic imports at the already-built module URLs. */
const link = (source: string, urls: Record<string, string>): string =>
  source.replace(/(\bfrom\s*|\bimport\s*\(\s*)(["'])([^"']+)\2/g, (whole, lead: string, q: string, spec: string) =>
    urls[spec] === undefined ? whole : `${lead}${q}${urls[spec]}${q}`,
  )

let spins = 0

function keyedLoader(gateway: { fetch(r: Request): Promise<Response> }): { loader: WorkerLoaderLike; ids: string[] } {
  const warm = new Map<string, { fetch(): Promise<Response> }>()
  const ids: string[] = []
  const loader: WorkerLoaderLike = {
    get: (id, getCode) => {
      ids.push(id)
      return {
        getEntrypoint: () => ({
          fetch: async () => {
            let entry = warm.get(id)
            if (entry === undefined) {
              spins += 1
              const { modules, mainModule } = await getCode()
              const urls: Record<string, string> = {}
              // Dependency order; `entry.mjs` (the main module) comes last.
              for (const name of ['./harness.mjs', 'suite:env', 'vitest', './suite-tests.mjs', mainModule]) {
                urls[name] = dataUrl(`${link(modules[name]!.js, urls)}\n//# spin ${spins}`)
              }
              entry = ((await import(/* @vite-ignore */ urls[mainModule]!)) as { default: { fetch(): Promise<Response> } }).default
              warm.set(id, entry)
            }
            // What the entry patches is isolate-global on the platform; here it
            // is this process, so put it back.
            const g = globalThis as Record<string, unknown>
            const names = ['fetch', '__APIQA_VITEST_RUNS__', 'describe', 'it', 'test', 'expect', 'vi']
            const saved = names.map((n) => [n, g[n]] as const)
            const random = Math.random
            g.fetch = (input: string | URL | Request, init?: RequestInit) => gateway.fetch(new Request(input, init))
            try {
              return await entry.fetch()
            } finally {
              Math.random = random
              for (const [n, v] of saved) {
                if (v === undefined) delete g[n]
                else g[n] = v
              }
            }
          },
        }),
      }
    },
  }
  return { loader, ids }
}

const SUITE = `import { origin, vars, sandbox } from 'suite:env'
it('the target answers', async () => {
  const r = await fetch(origin + '/status?tenant=' + vars.tenant)
  expect(r.status).toBe(200)
})
it('writes only in a sandbox', async () => {
  if (sandbox) expect((await fetch(origin + '/things', { method: 'POST', body: '{}' })).status).toBe(200)
})`

const request = (over: Partial<ExecRunRequest> = {}): ExecRunRequest => ({
  artifactKind: 'document',
  testsSource: SUITE,
  origin: 'https://one.example',
  vars: { tenant: 'one' },
  environment: 'public',
  sandbox: false,
  seed: 7,
  declarativeRows: 0,
  digest: `sha256:${'ab'.repeat(32)}`,
  ...over,
})

/** one.example works; two.example is down. */
function setup() {
  const seen: string[] = []
  const gateway = createOutboundGateway(async (url, init) => {
    seen.push(`${init?.method ?? 'GET'} ${url}`)
    return new Response('{}', { status: new URL(url).hostname === 'one.example' ? 200 : 503 })
  })
  const { loader, ids } = keyedLoader(gateway)
  return { runner: workerLoaderExecRunner(loader, { outbound: gateway }), seen, ids }
}

describe('two targets pinning the same suite bytes', () => {
  it('each is graded against its own origin and vars', async () => {
    const { runner, seen } = setup()
    const one = await runner.run(request())
    const two = await runner.run(request({ origin: 'https://two.example', vars: { tenant: 'two' } }))

    expect(seen).toEqual(['GET https://one.example/status?tenant=one', 'GET https://two.example/status?tenant=two'])
    expect(one.status === 'ran' && one.results.map((r) => r.status)).toEqual(['pass', 'pass'])
    // two.example is down: its run must say so, not repeat one.example's pass.
    expect(two.status === 'ran' && two.results.map((r) => r.status)).toEqual(['fail', 'pass'])
  })

  it("one run's sandbox flag never carries over to a run without it", async () => {
    const { runner, seen } = setup()
    await runner.run(request({ sandbox: true }))
    expect(seen).toContain('POST https://one.example/things')
    seen.length = 0
    const open = await runner.run(request({ sandbox: false }))
    expect(open.status).toBe('ran')
    expect(seen).toEqual(['GET https://one.example/status?tenant=one'])
  })
})

describe('the id', () => {
  const idOf = async (over: Partial<ExecRunRequest> = {}): Promise<string> => {
    const { runner, ids } = setup()
    await runner.run(request(over))
    return ids[0]!
  }

  it('is the same for the same program, and differs for every input compiled into it', async () => {
    const base = await idOf()
    expect(await idOf()).toBe(base)
    const changed: Partial<ExecRunRequest>[] = [
      { origin: 'https://two.example' },
      { vars: { tenant: 'two' } },
      { sandbox: true },
      { seed: 8 },
      { limits: { cpuMs: 1_000 } },
      { testsSource: `${SUITE}\n` },
      { digest: undefined, testsSource: `${SUITE}\n\n` },
    ]
    const ids = new Set([base])
    for (const over of changed) ids.add(await idOf(over))
    expect(ids.size).toBe(changed.length + 1)
  })
})
