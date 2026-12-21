import assert from 'node:assert/strict'
import { test } from 'node:test'
import { expand, resolveSubject } from './report.mjs'

const options = { durable: true }
const ids = [
  'grant-transaction@1',
  'order-identity@1',
  'settlement-recovery@1',
  'access-handoff@1',
  'buyer-result@1',
]

test('the pinned catalog exposes a source, limits and a failure for each required guarantee', async () => {
  const view = await expand(options)
  const { subject } = await resolveSubject(options)
  assert.match(subject.guarantees, /^[a-f0-9]{64}$/)
  assert.equal(view.guarantees.revision, subject.guarantees)
  assert.equal(view.guarantees.cloudTest, subject.cloudTest)
  assert.match(subject.cloudObserver, /^[a-f0-9]{64}$/)
  assert.equal(view.guarantees.cloudObserver, subject.cloudObserver)
  assert.notEqual(subject.cloudObserver, subject.cloudTest)
  assert.deepEqual(
    view.guarantees.entries.map((e) => e.id),
    ids
  )
  for (const entry of view.guarantees.entries) {
    for (const field of ['origin', 'claim', 'assumptions', 'excludes', 'control'])
      assert.ok(entry[field]?.length)
  }
  assert.equal(
    view.guarantees.entries[0].origin,
    view.contract.uses['Entitlement.grant'].origins.oneGrant
  )
  assert.equal(view.guarantees.entries[1].origin, view.purchase.origin)
  assert.equal(view.guarantees.entries[2].theorem, 'verifiedRecovery')
  assert.equal(view.guarantees.entries[4].theorem, null)
  assert.deepEqual(view, await expand(options))
  assert.equal((await expand()).guarantees, undefined)
})

test('omitted, renamed, weakened, unknown or reassigned required guarantees cannot pass resolution', async () => {
  const { guarantees } = await expand(options)
  const base = guarantees.entries
  for (const entries of [
    base.slice(0, 4),
    [...base, base[0]],
    [...base, { id: 'other@1' }],
    base.map((e, i) => (i === 2 ? { ...e, id: 'recovery@2' } : e)),
    base.map((e, i) => (i === 0 ? { ...e, assumptions: [] } : e)),
    base.map((e, i) => (i === 4 ? { ...e, theorem: 'verifiedBinding' } : e)),
  ])
    await assert.rejects(resolveSubject({ ...options, guarantees: entries }), /guarantee catalog/)
})
