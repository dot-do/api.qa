import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { proveRecovery, recoveryChallenge } from './settlement.mjs'
import { resolveSubject } from './report.mjs'

const table = JSON.parse(
  readFileSync(
    resolve(process.env.PLATFORM ?? '../platform', 'spec/examples/settlement/policy.json'),
    'utf8'
  )
)

test('Lean checks the Platform table on arbitrary serial histories and the two-order composition', async () => {
  const ctx = await resolveSubject()
  const good = await proveRecovery(ctx, table)
  assert.equal(good.status, 'proved', JSON.stringify(good))
  assert.equal(good.theorem, 'verifiedRecovery')
  assert.ok(!good.axioms.includes('sorryAx'))
  for (const [index, decision] of [
    ['111', 'charge'],
    ['110', 'deny'],
    ['001', 'charge'],
    ['101', 'deny'],
  ]) {
    const result = await proveRecovery(ctx, { ...table, [index]: decision })
    assert.equal(result.status, 'refuted', JSON.stringify(result))
    assert.equal(result.counterexample.cell, index)
    assert.equal(result.counterexample.actual, decision)
  }
  for (const malformed of [
    { ...table, 110: 'recover\n#eval 1' },
    { ...table, extra: 'recover' },
    {},
  ])
    await assert.rejects(recoveryChallenge(ctx, malformed), /policy/)
})

test('restart receipts cannot reuse a memory run or substitute a settlement policy', async () => {
  const { capture, replay } = await import('./report.mjs')
  const settings = { durable: true }
  const run = await capture(settings)
  assert.equal(run.verdict.proof.status, 'proved')
  assert.equal(run.verdict.recovery.status, 'proved')
  assert.equal(run.verdict.transaction.status, 'proved')
  assert.deepEqual(
    run.verdict.guarantees.map((g) => [g.formal, g.observation]),
    [
      ['proved', 'pass'],
      ['proved', 'pass'],
      ['proved', 'pass'],
      ['unproved', 'pass'],
      ['unproved', 'unobserved'],
    ]
  )
  assert.equal(run.verdict.checkout.status, 'pass')
  assert.equal(run.verdict.checkout.restarts, 19)
  assert.equal(run.verdict.implementationProof, 'unproved')
  assert.equal(run.verdict.release, 'unverified')
  assert.equal((await replay(run, settings)).checkout.status, 'pass')
  await assert.rejects(replay(run), /subject/)
  const missing = structuredClone(run)
  delete missing.observations[0].record
  const withheld = await replay(missing, settings)
  assert.equal(withheld.checkout.status, 'inconclusive')
  assert.equal(withheld.recovery.status, 'proved')
  assert.deepEqual(
    withheld.guarantees.map((g) => g.observation),
    ['inconclusive', 'inconclusive', 'inconclusive', 'inconclusive', 'unobserved']
  )
  for (const field of [
    'guarantees',
    'cloudTest',
    'cloudObserver',
    'definition',
    'policyTable',
    'contract',
  ]) {
    const changed = structuredClone(run)
    changed.subject[field] = 'stale'
    await assert.rejects(replay(changed, settings), /subject/)
  }
  assert.equal(withheld.release, 'unverified')
  run.subject.settlement = 'another'
  await assert.rejects(replay(run, settings), /subject/)
})
