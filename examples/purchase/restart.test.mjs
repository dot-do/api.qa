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
