import assert from 'node:assert/strict'
import { test } from 'node:test'
import { observe } from './observe.mjs'
import { inspect, resolveSubject } from './report.mjs'

// Negative control. Dispose of checkout after settlement and a lost grant reply.
// The grant ledger survives. A fresh checkout must not pass as a recovered order.
test('one grant can hide a second simulated charge after checkout state is lost', async (t) => {
  const { root, folder, policy } = await resolveSubject()
  const restartBefore = policy.required[0].id + '/retry'
  const observations = await observe(folder, root, policy, { restartBefore })
  const [lost, retry] = observations
  assert.deepEqual(lost.reply, { result: { exit: 76 } })
  assert.equal(retry.reply.result.grant.status, 'reuse')
  assert.equal(lost.grants.length, 1)
  assert.deepEqual(retry.grants, lost.grants)
  assert.equal(lost.history.orders[0].request, retry.history.orders[0].request)
  assert.equal(lost.history.charges.length, 1)
  assert.equal(retry.history.charges.length, 1)
  assert.equal(lost.history.charges[0].channel, policy.required[0].provider)
  assert.equal(retry.history.charges[0].channel, policy.market)
  const grade = inspect(observations, policy)
  assert.equal(grade.status, 'fail')
  assert.equal(grade.at, restartBefore)
  assert.match(grade.reason, /Rewritten orders/)
  t.diagnostic(
    'The retry reused the grant. A second Test checkout charged on the new channel. ' +
      'The verifier rejected the rewritten order history at ' +
      grade.at +
      '.'
  )
})

test('Platform retains each accepted order through a fresh checkout after every command', async () => {
  const { root, folder, policy } = await resolveSubject()
  const observations = await observe(folder, root, policy, { durable: true })
  const [first, second] = observations
  assert.equal(observations.length, 19)
  assert.deepEqual(first.history.charges, second.history.charges)
  assert.deepEqual(first.history.receipts, second.history.receipts)
  assert.equal(second.reply.result.grant.status, 'reuse')
  assert.equal(first.history.handoffs.length, 0)
  assert.equal(second.history.handoffs.length, 1)
  assert.equal(first.record.filter((row) => row.kind === 'settled').length, 1)
  assert.deepEqual(first.record, second.record.slice(0, first.record.length))
  const result = inspect(observations, policy, { durable: true })
  assert.equal(result.status, 'pass', JSON.stringify(result))
  assert.equal(result.restarts, 19)
  assert.equal(result.charges, 8)
  assert.equal(result.handoffs, 8)
  const truncated = structuredClone(observations)
  delete truncated[0].record
  assert.equal(inspect(truncated, policy, { durable: true }).status, 'inconclusive')
  for (const tamper of [
    (o) => o[0].record.pop(),
    (o) => o[1].record.push(o[0].record.find((r) => r.kind === 'settled')),
    (o) => {
      o[0].record.find((r) => r.kind === 'settled').body.charge.cents = 100
    },
    (o) => {
      o[0].record.find((r) => r.kind === 'authority').body.budget = 2000
    },
    (o) => {
      o[1].restarted = false
    },
    (o) => {
      o[1].record.find((r) => r.kind === 'delivery').body.result.rights = []
    },
  ]) {
    const bad = structuredClone(observations)
    tamper(bad)
    assert.equal(inspect(bad, policy, { durable: true }).status, 'fail')
  }
})
