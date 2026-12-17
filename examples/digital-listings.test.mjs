import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compileListingProfiles, verifyDigitalListings } from './digital-listings.mjs'
import { replayListings } from './listings-replay.mjs'
import { replayReport } from './replay-listings.mjs'
import { verifyListings } from './verify-listings.mjs'
import { verify } from '../../primitives.org.ai/packages/digital-specs/src/verify.mjs'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const source = read('./listings.feature')
const approved = JSON.parse(read('./listings.profiles.json'))
const pin = '411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd'
const absent = '/no-such-directory/listings'
const directory = process.env.LISTINGS_DIR
const localFixtures = { skip: !directory && 'Set LISTINGS_DIR to the trusted local listings directory' }
const script = file => fileURLToPath(new URL(file, import.meta.url))

function scratch(t) {
  const path = mkdtempSync(join(tmpdir(), 'listings-test-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}

test('the English examples reproduce the six complete pinned HTTP and MCP contracts', () => {
  assert.deepEqual(compileListingProfiles(source), approved)
})

test('warn is a proposal on the same profile, never permission to make a mandatory scenario optional', async () => {
  const warn = source.replace('  Scenario Outline: Homes', '  @warn\n  Scenario Outline: Homes')
  const proposal = compileListingProfiles(warn)
  assert.equal(proposal[1].name, 'homes-update')
  assert.equal(proposal[1].proposedPolicy, 'warn')
  assert.deepEqual(proposal[1].requirements, approved[1].requirements)
  assert.deepEqual(proposal.slice(3), approved.slice(3))
  await assert.rejects(verifyDigitalListings(absent, pin, warn), /differs from pinned listing profiles/)
  assert.deepEqual(compileListingProfiles(warn.replace('@warn', '@wran')), approved)
})

test('a mismatched pin, changed price, wrong ID or altered title fails before loading the target', async () => {
  await assert.rejects(verifyDigitalListings(absent, '0'.repeat(64)), /pin mismatch/)
  for (const change of [
    source.replace('319000', '325000'),
    source.replace('demo-board:702', 'demo-board:701'),
    source.replace('Senior Data Engineer', 'Data Engineer'),
    source.replace('demo-mls:701', 'demo-mls:007'),
  ]) {
    assert.notEqual(change, source)
    await assert.rejects(verifyDigitalListings(absent, pin, change), /differs from pinned listing profiles/)
  }
})

test('an omitted, duplicate, extra or reordered scenario fails before loading the target', async () => {
  const first = source.match(/^ +\| first .+$/m)[0]
  const second = source.match(/^ +\| update .+$/m)[0]
  for (const change of [
    source.replace(first + '\n', ''),
    source.replace(second, first),
    source.replace(second, second + '\n' + second),
    source.replace(first + '\n' + second, second + '\n' + first),
  ]) {
    assert.notEqual(change, source)
    await assert.rejects(verifyDigitalListings(absent, pin, change), /listing profiles/)
  }
})

test('missing, repeated, reordered, ambiguous or unknown steps cannot weaken a profile', () => {
  const wrong = source.match(/^ +And HTTP returns .+$/m)[0]
  const mcp = source.match(/^ +And MCP returns .+$/m)[0]
  for (const change of [
    source.replace(wrong, ''),
    source.replace(wrong, mcp),
    source.replace(mcp, mcp + '\n' + mcp),
    source.replace(wrong + '\n' + mcp, mcp + '\n' + wrong),
    source.replace('a tool error', 'the same fields'),
    source.replace('price 325000', 'price 325000 or 319000'),
    source.replace('homes API serves the', 'homes API serves the old API serves the'),
    source.replace('HTTP returns <result>', 'HTTP returns anything'),
    source.replace('listings:1', 'listings:2'),
  ]) {
    assert.notEqual(change, source)
    assert.throws(() => compileListingProfiles(change))
  }
})

test('missing captures cannot establish any of the 18 obligations', () => {
  const replay = replayListings(approved, [])
  assert.equal(replay.status, 'inconclusive')
  assert.deepEqual(replay.summary, { pass: 0, fail: 0, inconclusive: 18 })
})

test('replay reads recorded exchanges independently of original verdicts', localFixtures, async () => {
  const reports = []
  await verifyListings(directory, pin, undefined, (report, { stale }) => {
    if (!stale) reports.push(report)
  })
  const run = mutate => {
    const copy = structuredClone(reports)
    const items = copy[1].evidence.items
    mutate(items, role => items.find(i => i.role === 'pinned:' + role), copy[1])
    return replayListings(approved, copy)
  }
  const verdictOnly = run((_, __, report) => {
    report.passed = false
    report.requirements[0].verdict = 'fail'
  })
  assert.equal(verdictOnly.passed, true)
  for (const mutate of [
    (items, get) => items.splice(items.indexOf(get('mcp')), 1),
    (items, get) => items.push(get('mcp')),
    (_, get) => { get('mcp').body = '{}' },
    (_, get) => { get('mcp').truncated = true },
    (_, get) => { get('wrong-source').status = null },
    (_, get) => { get('listing').url = 'https://local.test/other' },
  ]) {
    const replay = run(mutate)
    assert.equal(replay.status, 'inconclusive')
    assert.deepEqual(replay.summary, { pass: 17, fail: 0, inconclusive: 1 })
  }
  const tampered = run((_, get) => {
    get('wrong-source').status = 200
    get('listing').body = get('listing').body.replace('319000', '325000')
    get('mcp').body = get('mcp').body.replaceAll('319000', '325000')
  })
  assert.equal(tampered.status, 'fail')
  assert.deepEqual(tampered.failed, ['homes-update/listing', 'homes-update/wrong-source', 'homes-update/mcp'])
})

test('the CLI emits replayable JSON and rejects stale results', localFixtures, () => {
  const runner = fileURLToPath(new URL('./digital-listings.mjs', import.meta.url))
  const result = JSON.parse(execFileSync(process.execPath, [runner, directory, pin]))
  assert.equal(result.mode, 'local unsigned advisory')
  assert.equal(result.synthetic, true)
  assert.equal(result.attested, false)
  assert.equal(result.pin, pin)
  assert.equal(result.status, 'pass')
  assert.equal(result.sourceSha256, createHash('sha256').update(source).digest('hex'))
  assert.equal(result.vocabulary, 'listings@1')
  assert.match(result.vocabularySha256, /^[0-9a-f]{64}$/)
  assert.equal(result.contractStatus, 'pass')
  assert.equal(result.passed, 18)
  assert.deepEqual(result.profiles.map(row => row.name), approved.map(profile => profile.name))
  for (const [i, row] of result.profiles.entries()) {
    assert.deepEqual(row.verdicts, { listing: 'pass', 'wrong-source': 'pass', mcp: 'pass' })
    assert.equal(row.digest, createHash('sha256').update(JSON.stringify(approved[i])).digest('hex'))
  }
  assert.equal(result.staleControl.passed, false)
  assert.deepEqual(result.staleControl.verdicts, { listing: 'fail', 'wrong-source': 'pass', mcp: 'fail' })
  const { replay } = result
  assert.equal(replay.staleDetected, true)
  assert.equal(replay.attested, false)
  assert.deepEqual(replay.summary, { pass: 18, fail: 0, inconclusive: 0 })
  assert.equal(verify(replay).status, 'pass')
  assert.equal(verify(replay.staleControl).status, 'fail')
  assert.deepEqual(replay.staleControl.failed, ['homes-update/listing', 'homes-update/mcp'])
  assert.deepEqual(replay.staleControl.observations[0].actual, { status: 200, id: 'demo-mls:701', listPrice: 325000 })
  assert.doesNotMatch(JSON.stringify(replay), /"body"|"headers"|Example City|jobs\.example\.test/)
  const missing = { ...replay, observations: replay.observations.slice(1) }
  assert.equal(verify(missing).status, 'inconclusive')
  replay.observations[0].actual.listPrice = 1
  assert.equal(verify(replay).status, 'fail')
})

test('offline replay ignores embedded claims and rejects joint omission against an external pin', localFixtures, async t => {
  const file = join(scratch(t), 'report.json')
  const report = await verifyDigitalListings(directory, pin)
  const run = input => {
    writeFileSync(file, JSON.stringify(input))
    const result = spawnSync(process.execPath, [script('./replay-listings.mjs'), file, pin], { encoding: 'utf8' })
    return { code: result.status, ...JSON.parse(result.stdout) }
  }
  const intact = run(report)
  assert.equal(intact.code, 0)
  assert.equal(intact.status, 'pass')
  assert.equal(intact.staleDetected, true)
  assert.equal(intact.attested, false)
  const omitted = structuredClone(report)
  omitted.replay.claims.shift()
  omitted.replay.observations.shift()
  assert.equal(verify(omitted.replay).status, 'pass')
  const incomplete = run(omitted)
  assert.equal(incomplete.code, 2)
  assert.equal(incomplete.status, 'inconclusive')
  assert.deepEqual(incomplete.summary, { pass: 17, fail: 0, inconclusive: 1 })
  assert.deepEqual(incomplete.inconclusive, ['homes-first/listing'])

  report.replay.observations[0].actual.listPrice = 1
  report.replay.claims[0].expected.listPrice = 1
  const changed = run(report)
  assert.equal(changed.code, 1)
  assert.deepEqual(changed.failed, ['homes-first/listing'])
  assert.throws(() => replayReport(report, '0'.repeat(64)), /profile pin mismatch/)
  assert.throws(() => replayReport({ ...report, pin: '0'.repeat(64) }, pin), /Report pin mismatch/)
  report.replay.observations.push(report.replay.observations[0])
  assert.throws(() => replayReport(report, pin), /duplicate/)
})

test('offline replay requires the original price over HTTP and MCP with isolation intact', localFixtures, async () => {
  const report = await verifyDigitalListings(directory, pin)
  for (const mutate of [
    rows => { rows[0].actual.listPrice = 319000 },
    rows => { rows[1].actual.status = 200 },
    rows => { rows[2].actual['result.structuredContent.listPrice'] = 1 },
  ]) {
    const copy = structuredClone(report)
    mutate(copy.replay.staleControl.observations)
    const replay = replayReport(copy, pin)
    assert.equal(replay.status, 'fail')
    assert.equal(replay.staleDetected, false)
  }
  delete report.replay.staleControl
  assert.equal(replayReport(report, pin).status, 'inconclusive')
})

test('ordinary target failures leave a replayable report while verifyListings still fails fast', async t => {
  const broken = scratch(t)
  writeFileSync(join(broken, 'fixtures.ts'),
    "export const fixtures = [{businessId:'homes'}, {businessId:'jobs'}]")
  writeFileSync(join(broken, 'preview.ts'),
    "export const handler = () => () => new Response('unrelated private response', {status:503})")
  await assert.rejects(verifyListings(broken, pin), /Failed homes-first/)
  const run = spawnSync(process.execPath, [script('./digital-listings.mjs'), broken, pin], { encoding: 'utf8' })
  assert.equal(run.status, 1)
  assert.doesNotMatch(run.stdout, /unrelated private response/)
  const report = JSON.parse(run.stdout)
  assert.equal(report.status, 'fail')
  assert.equal(report.passed, 0)
  assert.equal(report.profiles.length, 6)
  assert.equal(report.replay.observations.length, 18)
  const replay = replayReport(report, pin)
  assert.deepEqual(replay.summary, { pass: 0, fail: 18, inconclusive: 0 })
  assert.equal(replay.status, 'fail')
  assert.equal(replay.staleDetected, false)
})
