import { expect, it } from 'vitest'
import { sha256Hex } from '../src/digest.js'
import { verifyPinnedSpec } from '../src/pinned.js'
import { jsonReport } from '../src/reporters.js'
import { GOOD, goodTargetRoutes, makeFetcher } from './helpers.js'

it('CI distinguishes a stale HTTP 200 from an unreachable endpoint and accepts the correction under the same pin', async () => {
  const spec = JSON.stringify({
    $type: 'PinnedSpec', name: 'widget limits', version: '2',
    requirements: [
      {
        id: 'current', kind: 'endpoint', method: 'GET', path: '/limits',
        expect: { status: 200, paths: [{ path: 'release', equals: 'v2' }, { path: 'limit', equals: 20 }] },
      },
      {
        id: 'previous', kind: 'endpoint', method: 'GET', path: '/v1/limits',
        expect: { status: 200, paths: [{ path: 'release', equals: 'v1' }, { path: 'limit', equals: 10 }] },
      },
    ],
  })
  const expectedDigest = await sha256Hex(spec)
  const answer = (release: string, limit: number) => ({
    status: 200, contentType: 'application/json', body: JSON.stringify({ release, limit }),
  })

  function check(currentLimit: number | null) {
    const fetcher = makeFetcher({
      ...goodTargetRoutes(),
      'GET /limits': () => {
        if (currentLimit === null) throw new TypeError('connection refused')
        return answer('v2', currentLimit)
      },
      'GET /v1/limits': () => answer('v1', 10),
    })
    return verifyPinnedSpec(GOOD, spec, { fetcher, expectedDigest, mode: 'local', seed: 1, delayMs: 0 })
  }

  const stale = await check(10)
  const unavailable = await check(null)
  const corrected = await check(20)

  for (const report of [stale, unavailable, corrected]) {
    expect(report.attested).toBe(false)
    expect(report.spec.digest).toBe(expectedDigest)
    expect(report.requirements).toContainEqual(expect.objectContaining({ id: 'previous', verdict: 'pass' }))
  }
  expect(stale.evidence.items).toContainEqual(expect.objectContaining({ role: 'pinned:current', status: 200 }))
  expect(unavailable.evidence.items).toContainEqual(expect.objectContaining({ role: 'pinned:current', status: null }))
  for (const [report, cause] of [
    [stale, /path limit = 10, wanted 20/],
    [unavailable, /fetch failed.*connection refused/],
  ] as const) {
    const ci = jsonReport(report)
    expect(ci).toMatchObject({ verdict: 'FAILED', exitCode: 1 })
    expect(ci.suites[0]?.cases.find((c) => c.id === 'current')?.detail).toMatch(cause)
  }
  expect(corrected.requirements).toContainEqual(expect.objectContaining({ id: 'current', verdict: 'pass' }))
  expect(corrected.evidence.items).toContainEqual(expect.objectContaining({
    role: 'pinned:current', method: 'GET', url: `${GOOD}/limits`, status: 200,
  }))
  const ci = jsonReport(corrected)
  expect(ci).toMatchObject({ verdict: 'PASSED', exitCode: 0 })
  expect(ci.suites[0]?.cases.find((c) => c.id === 'current')?.status).toBe('pass')
})
