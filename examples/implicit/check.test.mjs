import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { claims, validateCoverage } from './coverage.mjs'
import { verifyDefinitions, checkDefinition } from './definitions.mjs'
import { observe } from './observe.mjs'
import { capture, replay, subject } from './report.mjs'

const root = resolve(process.env.PRIMITIVES ?? '../primitives.org.ai')

test('operator pins the exact contract and compiled steps, including a change of provider', async () => {
  const { base, weekly, index } = await verifyDefinitions(root)
  assert.notEqual(base.contract.revision, index.contract.revision)
  assert.deepEqual(base.plan, index.plan)
  assert.notDeepEqual(base.plan, weekly.plan)
  await assert.rejects(checkDefinition('base', index), /contract/)
  const edited = structuredClone(base)
  edited.contract.uses['Company.email'].ensures.maxAge = '180d'
  await assert.rejects(checkDefinition('base', edited), /contract/)
  const hidden = structuredClone(base)
  Object.defineProperty(hidden.contract.source, '__proto__', {
    value: 'unreviewed',
    enumerable: true,
  })
  await assert.rejects(checkDefinition('base', hidden), /contract/)
  base.plan.cases.pop()
  await assert.rejects(checkDefinition('base', base), /plan/)
})

test('api.qa observes the two clocks, both providers, authority and real persisted effects', async () => {
  const profiles = await verifyDefinitions(root)
  const report = await observe(root, profiles)
  assert.equal(report.mode, 'local')
  assert.equal(report.attested, false)
  assert.equal(
    report.passed,
    true,
    JSON.stringify(report.requirements.filter((c) => c.verdict !== 'pass'))
  )
  const read = (name) =>
    JSON.parse(report.evidence.items.find((i) => i.role === 'pinned:' + name).body).observation
  assert.equal(read('weekly-company').result.status, 'stale')
  assert.equal(read('index-company').result.company.employees, 3)
  assert.deepEqual(read('after-rollback'), [])
  assert.deepEqual(read('after-lost-reply'), [{ tenant: 'A', payment: 'P' }])
  assert.deepEqual(read('after-retries'), [
    { tenant: 'A', payment: 'P' },
    { tenant: 'B', payment: 'P' },
  ])
  assert.deepEqual(
    read('competing-writers').map((r) => r.result.status),
    ['insert', 'reuse', 'reuse', 'reuse', 'reuse', 'reuse']
  )
  assert.deepEqual(read('after-race'), [
    { tenant: 'A', payment: 'P' },
    { tenant: 'A', payment: 'Q' },
    { tenant: 'B', payment: 'P' },
  ])
  const steps = report.evidence.items
    .filter((i) => i.role.startsWith('pinned:transition-'))
    .map((i) => JSON.parse(i.body).observation)
  assert.equal(steps.length, 16)
  assert.equal(steps.filter((s) => s.reply.result.status === 'deny').length, 14)
  assert.equal(steps.filter((s) => s.reply.result.status === 'reuse').length, 1)
  for (const s of steps) {
    assert.deepEqual(s.before, read('after-race'))
    if (s.reply.result.status === 'insert')
      assert.deepEqual(s.after, [...s.before, { tenant: 'B', payment: 'Q' }])
    else assert.deepEqual(s.after, s.before)
  }
})

test('offline replay ignores verdicts, requires all claims and binds model, code and profile', async () => {
  const pin = await subject(root)
  const receipt = await capture(root, pin)
  const reviewed = await replay(root, receipt)
  assert.equal(reviewed.grantModel.status, 'proved')
  assert.equal(reviewed.deployment, 'unobserved')
  assert.equal(reviewed.attested, false)
  assert.equal(reviewed.claims.filter((c) => c.probeStatus === 'pass').length, 17)
  assert.deepEqual(
    reviewed.implementation.map(({ use, status }) => [use, status]),
    [
      ['Company.email', 'pass'],
      ['Company.enrich', 'pass'],
      ['Entitlement.grant', 'pass'],
    ]
  )
  const changed = structuredClone(receipt)
  changed.subject.contracts.base.contract = 'different'
  await assert.rejects(replay(root, changed), /subject/)
  const forged = { ...receipt, passed: true, observations: [...receipt.observations] }
  forged.observations.pop()
  const partial = await replay(root, forged)
  assert.equal(partial.implementation[2].status, 'inconclusive')
  assert.equal(
    partial.claims.find((c) => c.op === 'Entitlement.grant.oneGrant').probeStatus,
    'inconclusive'
  )
  assert.equal(partial.claims.find((c) => c.op === 'Company.email.format').probeStatus, 'pass')
  forged.observations[0] = { ...forged.observations[0], body: '{"observation":{}}' }
  assert.equal((await replay(root, forged)).implementation[0].status, 'fail')
  forged.observations[1] = forged.observations[0]
  await assert.rejects(replay(root, forged), /duplicate|order/)
})

test('every compiled Then has a reviewed observation, including output fields and denial', async () => {
  const profiles = await verifyDefinitions(root)
  for (const profile of Object.values(profiles)) validateCoverage(profile)
  assert.equal(claims.length, 17)
  assert.equal(claims.filter((c) => c.model).length, 4)
  const denied = claims.find((c) => c.scenario === 'Entitlement.grant.denied')
  assert.deepEqual(denied.model, ['refused'])
  assert.ok(denied.probes.includes('after-denials'))
  const { base } = profiles
  base.plan.cases[0].steps.push({
    phase: 'then',
    op: 'Company.email.madeUp',
    args: { value: 'true' },
  })
  assert.throws(() => validateCoverage(base), /coverage/i)
})

test('the CLI emits a reviewable proof, and replay has distinct success, failure and unknown exits', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'apiqa-check-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'receipt.json')
  const run = (args, env = {}) =>
    spawnSync(process.execPath, ['examples/implicit/check.mjs', ...args], {
      env: { ...process.env, PRIMITIVES: root, ...env },
      encoding: 'utf8',
      timeout: 30000,
    })
  const challenge = run(['--challenge'])
  assert.match(challenge.stdout, /theorem verifiedGrant : Guarantee candidate/)
  const capture = run(['--json'])
  assert.equal(capture.status, 0, capture.stderr)
  const result = JSON.parse(capture.stdout)
  assert.equal(result.verdict.implementationProof, 'unproved')
  assert.equal(result.verdict.claims.length, 17)
  const check = (env) => {
    writeFileSync(file, JSON.stringify(result))
    return run(['--replay', file], env)
  }
  assert.equal(check().status, 0)
  result.verdict.attested = true
  result.verdict.deployment = 'verified'
  const missing = check({ LEAN: '/missing/lean' })
  assert.equal(missing.status, 2, missing.stderr)
  assert.match(missing.stdout, /inconclusive/)
  assert.match(missing.stdout, /unobserved/)
  result.observations[0].body = '{}'
  const failed = check()
  assert.equal(failed.status, 1, failed.stderr)
  assert.match(failed.stdout, /monthly-boundary/)
})

test('a proved table cannot hide a wrong reply in the implementation', async (t) => {
  const changed = mkdtempSync(join(tmpdir(), 'apiqa-mutant-'))
  t.after(() => rmSync(changed, { recursive: true, force: true }))
  for (const path of ['packages', 'node_modules', 'pnpm-lock.yaml'])
    symlinkSync(join(root, path), join(changed, path))
  const fixture = 'verification/implicit'
  cpSync(join(root, fixture), join(changed, fixture), { recursive: true })
  const file = join(changed, fixture, 'run.mjs')
  const source = readFileSync(file, 'utf8')
  const mutant = source.replace(
    'console.log(',
    "if(result.status==='reuse') result.status='insert'\nconsole.log("
  )
  assert.notEqual(source, mutant)
  writeFileSync(file, mutant)
  const original = await subject(root)
  const pin = await subject(changed)
  assert.notEqual(pin.candidate, original.candidate)
  await assert.rejects(capture(changed, original), /subject/)
  const receipt = await capture(changed, pin)
  const { grantModel, implementation } = await replay(changed, receipt)
  assert.equal(grantModel.status, 'proved')
  assert.equal(implementation[2].status, 'fail')
  assert.ok(implementation[2].findings.some((f) => f.id === 'redelivery'))
  assert.ok(!implementation[2].findings.some((f) => f.id === 'after-retries'))
  await assert.rejects(replay(root, receipt), /subject/)
})
