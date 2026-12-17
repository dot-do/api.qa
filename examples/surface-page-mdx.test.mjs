import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as compiler from 'digital-specs/feature'
import { compileSpec } from 'mdxe/spec'
import { fixture, policy } from '../../platform/github/edge/replay.mjs'
import { verifySurfaces } from './surface-check.mjs'
import { pageEvaluation } from './surface-page.mjs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const feature = read('./page.mdx')
const original = read('./page.feature')
const digest = text => createHash('sha256').update(text).digest('hex')
const expectedDigest = 'cb906de94931476d33d66320821ee1297bee8dbadbb7be7882b1c99e6a22e8ea'
const options = { compileSpec, feature, uri: 'page.mdx', expectedDigest }
const bindings = {
  uri: options.uri, compiler,
  assertions: JSON.parse(read('./page.assertions.json')),
  predicates: JSON.parse(read('./page.predicates.json')),
}

async function observe(evaluate, { leakDraft, change } = {}) {
  const { transport, registry } = await fixture({ leakDraft })
  change?.(registry.get(policy.production.baseUrl))
  return verifySurfaces({ policy, evaluate, transport, resolveSurface: key => registry.get(key.baseUrl) })
}

test('the linked launch contract expands to the original pinned bytes without evaluating MDX', () => {
  const source = feature + '\nimport "./never-execute.js"\n\n<UnregisteredComponent />\n'
  const { gherkin, cases } = compileSpec(source, bindings)
  assert.equal(gherkin, original)
  assert.equal(digest(gherkin), expectedDigest)
  assert.equal(cases.length, 2)
  assert.doesNotThrow(() => pageEvaluation({ ...options, feature: source }))
})

test('the same five obligations run on both actual Platform CMS editions from MDXLD and Gherkin', async () => {
  const linked = await observe(pageEvaluation(options))
  const legacy = await observe(pageEvaluation({ feature: original, expectedDigest }))
  for (const surface of ['preview', 'production']) {
    const { subject, status, evidence, exchanges, releaseAuthorized } = linked[surface]
    assert.equal(status, 'pass')
    assert.equal(releaseAuthorized, false)
    assert.equal(subject.revision, policy[surface].revision)
    assert.equal(subject.baseUrl, policy[surface].baseUrl)
    assert.equal(evidence.specId, 'https://example.com/specs/launch-announcement')
    assert.equal(evidence.specSourceDigest, digest(feature))
    assert.equal(legacy[surface].evidence.specId, undefined)
    assert.equal(evidence.digest, expectedDigest)
    assert.deepEqual(evidence.summary, { pass: 5, fail: 0, inconclusive: 0 })
    assert.deepEqual(evidence.replay, legacy[surface].evidence.replay)
    assert.deepEqual(exchanges, legacy[surface].exchanges)
  }
})

test('production accidentally publishing the preview HTML fails only that representation', async () => {
  const report = await observe(pageEvaluation(options), { leakDraft: true })
  assert.equal(report.preview.status, 'pass')
  assert.equal(report.production.status, 'fail')
  assert.deepEqual(report.production.evidence.failed, ['home-html'])
})

test('the deployment registry cannot substitute the preview revision for production', async () => {
  const report = await observe(pageEvaluation(options), {
    change(record) { record.revision = policy.preview.revision },
  })
  assert.equal(report.preview.status, 'pass')
  assert.equal(report.production.status, 'inconclusive')
  assert.deepEqual(report.production.exchanges, [])
})

test('changing only the linked identity is rejected even with unchanged approved Gherkin', () => {
  const changed = feature.replace('specs/launch-announcement', 'specs/other')
  assert.equal(compileSpec(changed, bindings).gherkin, original)
  assert.throws(() => pageEvaluation({ ...options, feature: changed }), /identity/)
})

test('a shortened contract, a new operation or a proposal declaring itself approved cannot pass', () => {
  const shorter = feature.replace('pages/announcement@1', 'pages/post@1').replace(/^        other: .*\n/gm, '')
  assert.equal(compileSpec(shorter, bindings).cases[0].steps.length, 4)
  assert.throws(() => pageEvaluation({ ...options, feature: shorter }), /digest/)
  assert.throws(() => pageEvaluation({ ...options, feature: feature.replace('readPost', 'editPost') }), /predicate/)
  assert.throws(() => pageEvaluation({ ...options, feature: feature.replace('feature:', 'approved: true\nfeature:') }), /approved/)
  const altered = feature.replaceAll('Friday', 'Sunday')
  const replacement = compileSpec(altered, bindings).gherkin
  assert.throws(() => pageEvaluation({ ...options, feature: altered }), /digest/)
  assert.throws(() => pageEvaluation({ ...options, feature: altered, expectedDigest: digest(replacement) }), /digest/)
  assert.throws(() => pageEvaluation({ feature: replacement, expectedDigest: digest(replacement) }), /digest/)
})

test('a host compiler returning a weaker case list than the approved rendered text is rejected', () => {
  function inconsistent(...args) {
    const doc = compileSpec(...args)
    doc.cases[0].steps.pop()
    return doc
  }
  assert.throws(() => pageEvaluation({ ...options, compileSpec: inconsistent }), /operation|scenario/)
})
