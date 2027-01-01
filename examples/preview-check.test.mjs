import assert from 'node:assert/strict'
import test from 'node:test'
import { sha256 } from './listings-profiles.mjs'
import { runPreviewCheck, verifyPreviewCheck } from './preview-check.mjs'

const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
const start = 100_000
const job = {
  appId: 17, installationId: 23, checkSuiteId: 81, repositoryId: 42, headSha: 'a'.repeat(40),
  execution: 'preview', profileSha256: '411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd',
}
const policy = {
  ...job, profile: 'homes-update', namespace: 'homes.test', path: 'fixtures/homes.mdx', runtimeDigest: sha256('runtime'),
}

// Fixtures start at the MDXE case boundary. The cross-repo demo reads an actual MDX document.
function example({ warn = false, stale = false } = {}) {
  const source = warn ? '@warn' : ''
  const { repositoryId, headSha } = job
  const { namespace, path, runtimeDigest } = policy
  const sourceDigest = sha256(source)
  const artifact = sha256(JSON.stringify([runtimeDigest, sourceDigest]))
  const deployment = sha256(JSON.stringify([repositoryId, headSha, namespace, path, artifact, 'Test']))
  const preview = {
    source, generation: 1,
    receipt: { repositoryId, headSha, namespace, path, runtimeDigest, sourceDigest, artifact, deployment, environment: 'Test' },
    async fetch(request) {
      calls.push(request.method + ' ' + new URL(request.url).pathname)
      const row = { id: 'demo-mls:701', listPrice: stale ? 325000 : 319000 }
      if (request.method === 'POST') {
        const { id } = await request.json()
        return Response.json({ id, jsonrpc: '2.0', result: { structuredContent: row } })
      }
      if (request.url.endsWith('demo-mls%3A701')) return Response.json(row)
      return new Response(null, { status: 404 })
    },
  }
  function compileGherkin(text, { uri }) {
    return { uri, cases: [{
      name: 'Correction', line: 7, tags: ['@vocabulary(listings:1)', ...text.split(' ').filter(Boolean)],
      steps: [
        ['given', 'the homes API serves the update snapshot'],
        ['when', 'I look up "demo-mls:701"'],
        ['then', 'HTTP returns 200 with that ID and price 319000'],
        ['then', 'HTTP returns 404 for "demo-board:702" from another source'],
        ['then', 'MCP returns the same fields'],
      ].map(([phase, text], i) => ({ phase, text, line: 8 + i })),
    }] }
  }
  const calls = []
  const shared = { policy, now: () => start, resolveTest: () => preview }
  const collect = options => runPreviewCheck(job, { ...shared, compileGherkin, privateKey, ...options })
  const check = (envelope, options) => verifyPreviewCheck(envelope, { ...shared, job, publicKey, ...options })
  return { preview, calls, collect, check }
}

for (const warn of [false, true]) for (const stale of [false, true]) {
  test('Test decision preserves policy and measurements, warn=' + warn + ' stale=' + stale, async () => {
    const { calls, collect, check } = example({ warn, stale })
    const envelope = JSON.parse(JSON.stringify(await collect()))
    const { result } = envelope.statement
    assert.equal(result.policyStatus, warn ? 'fail' : 'pass')
    assert.equal(result.contractStatus, warn ? 'fail' : 'pass')
    assert.equal(result.proposedPolicy, warn ? 'warn' : 'required')
    assert.equal(result.approvedPolicy, 'required')
    assert.equal(result.summary.pass, stale ? 1 : 3)
    assert.deepEqual(result.failed, stale ? ['homes-update/listing', 'homes-update/mcp'] : [])
    assert.equal(result.attested, false)
    const decision = await check(envelope)
    assert.equal(decision.dryRun, true)
    assert.equal(decision.releaseAuthorized, false)
    assert.equal(decision.status, warn || stale ? 'fail' : 'pass')
    assert.equal(decision.conclusion, warn || stale ? 'failure' : 'success')
    assert.equal(decision.headSha, job.headSha)
    assert.equal(decision.deployment, result.deployment)
    assert.deepEqual(calls, ['GET /listings/demo-mls%3A701', 'GET /listings/demo-board%3A702', 'POST /mcp'])
  })
}

function pending(decision) {
  assert.equal(decision.status, 'inconclusive')
  assert.equal(decision.conclusion, null)
  assert.equal(decision.releaseAuthorized, false)
}

test('a fresh Test result expires and cannot be used before observation or past a deadline', async () => {
  const { collect, check } = example()
  const signed = await collect({ ttlMs: 50 })
  assert.equal((await check(signed, { now: () => start + 49 })).conclusion, 'success')
  pending(await check(signed, { now: () => start + 50 }))
  pending(await check(signed, { now: () => start - 1 }))
  assert.equal((await check(signed, { deadlineMs: start })).conclusion, 'failure')
  for (const ttlMs of [0, -1, 60_001, Infinity]) await assert.rejects(collect({ ttlMs }), /window/)
})

test('an unsigned run, altered observation or self-supplied verification key cannot pass', async () => {
  const { collect, check } = example()
  const signed = await collect()
  const other = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
  pending(await check(await collect({ privateKey: undefined })))
  pending(await check({ ...signed, publicKey }, { publicKey: other.publicKey }))
  pending(await check(signed, { publicKey: undefined }))
  signed.statement.result.replay.observations[0].actual.listPrice = 1
  pending(await check(signed))
})

test('a signature cannot move between commits, jobs, paths, pins, namespaces or runtime revisions', async () => {
  const { collect, check } = example()
  const signed = await collect()
  for (const changed of [
    { headSha: 'b'.repeat(40) }, { checkSuiteId: 82 }, { repositoryId: 43 }, { installationId: 24 },
    { appId: 18 }, { profileSha256: sha256('other') }, { profile: 'jobs-update' },
    { namespace: 'jobs.test' }, { path: 'fixtures/jobs.mdx' }, { runtimeDigest: sha256('runtime v2') },
  ]) pending(await check(signed, { policy: { ...policy, ...changed }, job: { ...job, ...changed } }))
})

test('retiring or replacing a preview before or after observation invalidates the handoff', async () => {
  const { preview, collect, check } = example()
  const signed = await collect()
  pending(await check(signed, { resolveTest: () => null }))
  pending(await check(signed, { resolveTest: () => ({ ...preview, source: 'different' }) }))
  pending(await check(signed, { resolveTest: () => ({ ...preview, generation: 2 }) }))
  let generation = 0
  const replaced = await collect({ resolveTest: () => ({ ...preview, generation: ++generation }) })
  assert.equal(replaced.statement.result.reason, 'Preview changed during verification')
  pending(await check(replaced))
})

test('missing preview and incomplete observations wait until a deadline and then block', async () => {
  const { collect, check, preview } = example()
  preview.fetch = async () => { throw Error('No response') }
  const offline = await collect({ resolveTest() { throw Error('Registry unavailable') } })
  assert.equal(offline.statement.result.reason, 'Preview registry unavailable')
  for (const envelope of [await collect({ resolveTest: () => null }), await collect(), offline]) {
    pending(await check(envelope))
    assert.equal((await check(envelope, { deadlineMs: start })).conclusion, 'failure')
  }
})
