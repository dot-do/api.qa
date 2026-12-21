import assert from 'node:assert/strict'
import { test } from 'node:test'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { capture, expand, inspect, replay, resolveSubject } from './report.mjs'
import policy from './requirements.json' with { type: 'json' }

// Copy the reviewed commerce code only. Each trial gets its own definition.
function candidate(t) {
  const home = mkdtempSync(join(tmpdir(), 'purchase-definition-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const rel = 'spec/examples/first-five'
  const original = join(resolve(process.env.SB ?? '../sb'), rel)
  const folder = join(home, rel)
  mkdirSync(join(folder, 'purchase'), { recursive: true })
  for (const path of [
    'catalog.mjs',
    'checkout.mjs',
    'capabilities.mjs',
    'purchase/purchases.mjs',
    'purchase/Key.lean',
    'purchase/observe.mjs',
    'purchase/access.mjs',
  ])
    copyFileSync(join(original, path), join(folder, path))
  const spec = JSON.parse(readFileSync(join(original, 'purchase/release.json'), 'utf8'))
  const publish = (release) =>
    writeFileSync(join(folder, 'purchase/release.json'), JSON.stringify(release))
  return { sb: home, spec, publish }
}

test('inspecting the default keeps it inherited until an explicit edit', async (t) => {
  const { sb, spec, publish } = candidate(t)
  publish(spec)
  const view = await expand({ sb })
  assert.equal(view.contract.revision, policy.definition)
  const grant = view.contract.uses['Entitlement.grant']
  assert.equal(grant.origins.retrySafe, 'implicit@1/Entitlement.grant')
  assert.deepEqual(grant.guards, { authorized: true, settled: true })
  assert.equal(view.purchase.grantKey, 'order')
  assert.equal(view.purchase.origin, spec.profile)
  assert.equal(view.purchase.obligation, policy.id)
  assert.deepEqual(await expand({ sb }), view)
  const source = JSON.parse(
    readFileSync(join(sb, 'spec/examples/first-five/purchase/release.json'), 'utf8')
  )
  assert.deepEqual(source, spec)
  assert.ok(!Object.hasOwn(source, 'grantKey'))
  publish({ ...spec, grantKey: 'order' })
  const explicit = await expand({ sb })
  assert.equal(explicit.purchase.origin, 'release.json#grantKey')
  assert.equal(explicit.purchase.grantKey, view.purchase.grantKey)
  assert.deepEqual(explicit.contract, view.contract)
  assert.notEqual(explicit.definition, view.definition)
  publish({ ...spec, grantKey: 'attempt' })
  assert.equal((await expand({ sb })).purchase.grantKey, 'attempt')
  publish(spec)
  assert.deepEqual(await expand({ sb }), view)
})

test('adding a second Offer only changes its definition and independent buyer requirements', async (t) => {
  const receipt = await capture()
  const { proof, checkout, release, implementationProof, deployment } = receipt.verdict
  const { sb, spec, publish } = candidate(t)
  publish({ ...spec, offers: spec.offers.slice(0, 1) })
  const baseline = await capture({
    sb,
    policy: { ...policy, required: policy.required.slice(0, 1) },
  })
  assert.equal(baseline.verdict.checkout.status, 'pass')
  assert.equal(baseline.verdict.checkout.checked, 10)
  assert.equal(baseline.verdict.checkout.orders, 4)
  for (const field of ['checkout', 'grant', 'checker', 'grantChecker', 'contract', 'plan'])
    assert.equal(baseline.subject[field], receipt.subject[field])
  assert.deepEqual(baseline.verdict.proof, proof)
  assert.notEqual(baseline.subject.definition, receipt.subject.definition)
  assert.notEqual(baseline.subject.requirements, receipt.subject.requirements)
  await assert.rejects(replay(baseline), /subject/)
  assert.equal(proof.status, 'proved')
  assert.equal(checkout.status, 'pass', JSON.stringify(checkout))
  assert.equal(checkout.checked, 19)
  assert.equal(checkout.orders, 8)
  assert.equal(checkout.charges, 8)
  assert.equal(checkout.grants, 8)
  assert.equal(checkout.handoffs, 8)
  assert.deepEqual(
    checkout.offers,
    policy.required.map((o) => o.id)
  )
  assert.equal(release, 'unverified')
  assert.equal(implementationProof, 'unproved')
  assert.equal(deployment, 'unobserved')
  const event = (id) => receipt.observations.find((x) => x.id === id)
  assert.deepEqual(event('lookup/lost').reply.result, { exit: 76 })
  assert.deepEqual(event('lookup/lost').history.handoffs, [])
  assert.equal(event('lookup/retry').history.handoffs.length, 1)
  assert.equal(event('bundle/retry').reply.result.grant.status, 'reuse')
  assert.equal(event('bundle/retry').reply.result.grant.receipt.payment, 'BO1')
  assert.equal(event('lookup/new').reply.result.grant.status, 'insert')
  assert.equal(
    event('lookup/rollback').grants.some((r) => r.payment === 'AO3'),
    false
  )
  assert.equal(event('lookup/recover').reply.result.grant.status, 'insert')
  assert.deepEqual(event('bundle/revoked').history.holds, [])

  const changed = structuredClone(receipt)
  changed.verdict.checkout.status = 'pass'
  delete changed.observations[0].history.charges
  const withheld = await replay(changed)
  assert.equal(withheld.proof.status, 'proved')
  assert.equal(withheld.checkout.status, 'inconclusive')
  assert.equal(withheld.release, 'unverified')
  assert.match(withheld.checkout.reason, /charges/)
  for (const mutate of [
    (o) => o[0].history.charges.push(o[0].history.charges[0]),
    (o) => o[0].history.handoffs.push(o[1].history.handoffs[0]),
    (o) => {
      o[0].history.quotes[0].offer.cents++
    },
    (o) => {
      o[0].history.receipts[0].quote = 'substituted'
    },
    (o) => {
      o.find((ev) => ev.id === 'lookup/quote').reply.result.quote = 'fabricated'
    },
    (o) => {
      o[1].reply.result.grant.status = 'insert'
    },
    (o) => {
      o[0].history.orders[0].offer.issuer = 'B'
    },
    (o) => {
      o[0].grants[0].payment = 'P1'
    },
    (o) => {
      o[1].history.bindings[1].via = 'unselected'
    },
    (o) => {
      o[1].history.receipts[0].id = 'other'
    },
    (o) => {
      o[0] = o[1]
    },
  ]) {
    const observations = structuredClone(receipt.observations)
    mutate(observations)
    assert.equal(inspect(observations, policy).status, 'fail')
  }
  const altered = structuredClone(receipt)
  altered.subject.release = 'another'
  await assert.rejects(replay(altered), /subject/)
})

test('the candidate cannot omit required Offers, change terms or withdraw the guarantee', async (t) => {
  const { sb, spec, publish } = candidate(t)
  for (const incomplete of [
    { ...spec, offers: spec.offers.slice(0, 1) },
    { ...spec, definition: {} },
    { ...spec, release: 'other' },
    { ...spec, offers: spec.offers.map((o) => ({ ...o, cents: o.cents + 1 })) },
    { ...spec, offers: spec.offers.map((o) => ({ ...o, rights: [] })) },
  ]) {
    publish(incomplete)
    await assert.rejects(capture({ sb }), /requirements/)
  }
  publish({ ...spec, grantKey: 'attempt' })
  const refused = await capture({ sb })
  assert.equal(refused.verdict.proof.status, 'refuted')
  assert.equal(refused.verdict.checkout.status, 'inconclusive')
  assert.equal(refused.observations.length, 0)
  publish(spec)
  const { subject } = await resolveSubject({ sb })
  assert.equal(subject.contract, policy.definition)
  assert.equal(subject.plan, policy.plan)
  assert.match(subject.requirements, /^[0-9a-f]{64}$/)
  writeFileSync(join(sb, 'spec/examples/first-five/checkout.mjs'), '// changed program')
  await assert.rejects(capture({ sb }), /Unreviewed checkout source/)
})
