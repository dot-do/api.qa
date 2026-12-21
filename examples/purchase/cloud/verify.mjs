// Remote control only. Use a private wrangler dev --remote probe on loopback.
// Never send buyer input or persist responses. The probe returns counts only.
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as same, parseArgs } from 'node:util'
import { replay } from '../report.mjs'
import { revision, observer } from './revision.mjs'

async function control(path, code, expectation) {
  try {
    const reply = await fetch('http://127.0.0.1:14872/' + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(55000),
    })
    if (reply.status !== code || !reply.headers.get('content-type')?.startsWith('application/json'))
      throw Error()
    const bytes = []
    for await (const chunk of reply.body) {
      if (bytes.length + chunk.length > 1024) throw Error()
      bytes.push(...chunk)
    }
    const result = JSON.parse(Buffer.from(bytes).toString('utf8'))
    if (!same(result, expectation)) throw Error()
    return true
  } catch {
    console.error('Missing or unexpected aggregate for', path)
    process.exitCode = 1
    return false
  }
}

const { values } = parseArgs({ options: { checkout: { type: 'string' } } })
let purchase
if (values.checkout !== undefined) {
  const receipt = JSON.parse(readFileSync(values.checkout, 'utf8'))
  const local = await replay(receipt, { durable: true })
  if (
    receipt.subject.cloudTest !== revision ||
    receipt.subject.cloudObserver !== observer ||
    local.checkout.status !== 'pass' ||
    local.guarantees.some((g) => g.theorem !== null && g.formal !== 'proved')
  )
    throw Error('A passing checkout for this source revision is required')
  purchase = { subject: receipt.subject, guarantees: local.guarantees }
}
const started = new Date().toISOString()
const fulfillment = await control('run', 200, {
  status: 'pass',
  revision,
  checks: 73,
  restarts: 5,
  orders: 3,
  simulatedCents: 125,
  grants: 3,
  deliveries: 3,
  savedMatters: 1,
})
const omissionDetected = await control('omit-matter', 422, {
  status: 'fail',
  phase: 'fulfillment-1',
  checks: 47,
  restarts: 4,
})
const isolation = await control('access', 200, {
  status: 'pass',
  revision,
  observer,
  checks: 23,
  restarts: 2,
  phase: 'complete',
})
const leakDetected = await control('leak-matter', 422, {
  status: 'fail',
  revision,
  observer,
  checks: 7,
  restarts: 1,
  phase: 'cross-order',
})
const totals = { baseline: 0, expanded: 0 }
for (const mode of ['baseline', 'expanded']) {
  const supported = mode === 'expanded'
  for (let index = 0; index < 10; index++) {
    const matches = await control('batch/' + mode + '/' + index, 200, {
      revision,
      mode,
      index,
      category: 'B',
      status: supported ? 'pass' : 'unsupported',
      phase: supported ? 'complete' : 'catalog',
      checks: supported ? 28 : 5,
      refusal: supported,
      result: supported,
      retry: supported,
      distinct: supported,
    })
    if (matches) totals[mode]++
  }
}
if (purchase) {
  // This remote run contributes only new observations. Preserve every
  // formal status and leave the release decision and attestation open.
  const result = purchase.guarantees.find((g) => g.id === 'buyer-result@1')
  result.observation =
    fulfillment && omissionDetected && isolation && leakDetected ? 'pass' : 'inconclusive'
}
console.log(
  JSON.stringify({
    purchase,
    revision,
    started,
    ended: new Date().toISOString(),
    fulfillment,
    omissionDetected,
    observer,
    isolation,
    leakDetected,
    attempted: 10,
    baselineUnsupported: totals.baseline,
    expandedPassed: totals.expanded,
    status: process.exitCode ? 'fail' : 'pass',
    release: 'unverified',
    attested: false,
  })
)
