import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { receiveGitHubCheck } from './github-check.mjs'
import { sha256 } from './listings-profiles.mjs'
import { openCheckWorker } from './worker.mjs'

const keys = () => crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
const signing = await keys()
const job = {
  repositoryId: 42, checkSuiteId: 81, appId: 17, installationId: 23, execution: 'preview',
  headSha: 'a'.repeat(40), profileSha256: '411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd',
}
const policy = {
  ...job, namespace: 'homes.test', profile: 'homes-update', path: 'fixtures/homes.mdx', runtimeDigest: sha256('runtime'),
}

// Start at the same parser boundary as the verifier tests. No live handlers.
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

function setup(t, { source = '', listPrice = 319000 } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'api-qa-worker-'))
  const filename = join(directory, 'checks.sqlite')
  const handles = new Set()
  t.after(() => {
    for (const worker of handles) worker.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const { repositoryId, headSha, namespace, path, runtimeDigest } = policy
  const sourceDigest = sha256(source)
  const artifact = sha256(JSON.stringify([runtimeDigest, sourceDigest]))
  const deployment = sha256(JSON.stringify([repositoryId, headSha, namespace, path, artifact, 'Test']))
  const state = { now: 1000, probes: 0, available: true }
  const target = {
    receipt: { repositoryId, headSha, namespace, path, runtimeDigest, sourceDigest, artifact, deployment, environment: 'Test' },
    generation: 1, source,
    async fetch(request) {
      state.probes++
      const row = { id: 'demo-mls:701', listPrice }
      if (request.method === 'POST') {
        const { id } = await request.json()
        return Response.json({ id, jsonrpc: '2.0', result: { structuredContent: row } })
      }
      return request.url.endsWith('demo-mls%3A701') ? Response.json(row) : new Response(null, { status: 404 })
    },
  }
  function open(options) {
    const worker = openCheckWorker({
      filename, policy, compileGherkin, ...signing, retryMs: 10, leaseMs: 50, ttlMs: 100, deadlineMs: 200,
      resolveTest: () => state.available ? target : null, now: () => state.now, ...options,
    })
    handles.add(worker)
    return worker
  }
  function close(worker) {
    worker.close()
    handles.delete(worker)
  }
  return { open, close, target, state }
}

test('signed receiver, restart, deduplication, delayed preview, one run and reporting without signing material', async t => {
  const { open, close, state } = setup(t)
  const delivery = randomUUID()
  const key = 'github:17:' + delivery
  const secret = randomUUID()
  const body = JSON.stringify({
    action: 'requested', installation: { id: 23 }, repository: { id: 42 },
    check_suite: { id: 81, app: { id: 17 }, head_sha: job.headSha },
  })
  function receive({ enqueueOnce }) {
    const request = new Request('https://api.qa.invalid/github/checks', {
      method: 'POST', body,
      headers: {
        'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', secret).update(body).digest('hex'),
        'X-GitHub-Event': 'check_suite', 'X-GitHub-Delivery': delivery,
      },
    })
    return receiveGitHubCheck(request, { secret, policy, enqueueOnce })
  }
  const ingress = open({ privateKey: undefined })
  assert.equal(await ingress.report(key), null)
  assert.equal((await receive(ingress)).status, 202)
  close(ingress)
  state.available = false
  const first = open()
  assert.equal((await receive(first)).status, 200)
  const waiting = await first.processNext()
  assert.equal(waiting.status, 'waiting')
  assert.equal(waiting.decision.conclusion, null)
  assert.deepEqual((await first.report(key)).decision, waiting.decision)
  assert.equal(waiting.nextAttemptAt, 1010)
  close(first)
  const second = open()
  assert.deepEqual(await second.processNext(), { status: 'busy', nextAttemptAt: 1010 })
  state.available = true
  state.now = 1010
  const completed = await second.processNext()
  assert.deepEqual(completed.job, job)
  assert.equal(completed.key, key)
  assert.equal(completed.status, 'completed')
  assert.equal(completed.attempts, 2)
  assert.equal(completed.decision.conclusion, 'success')
  assert.equal(completed.decision.releaseAuthorized, false)
  assert.equal(completed.decision.dryRun, true)
  assert.equal((await receive(second)).status, 200)
  assert.deepEqual(await second.processNext(), { status: 'empty' })
  close(second)
  const reporter = open({ privateKey: undefined, compileGherkin: undefined })
  assert.deepEqual(await reporter.report(key), completed)
  await assert.rejects(reporter.processNext(), /collector unavailable/)
  assert.equal(state.probes, 3)
})

test('report rechecks the trusted key, current generation, registry and expiry on every read', async t => {
  const { open, target, state } = setup(t)
  const worker = open()
  worker.enqueueOnce('A', job)
  assert.equal((await worker.processNext()).decision.status, 'pass')
  const other = open(await keys())
  assert.equal((await other.report('A')).decision.status, 'inconclusive')
  target.generation++
  assert.match((await worker.report('A')).decision.reason, /superseded/)
  delete target.generation
  assert.equal((await worker.report('A')).decision.conclusion, null)
  target.generation = 1
  state.available = false
  assert.equal((await worker.report('A')).decision.conclusion, null)
  state.available = true
  state.now += 100
  assert.match((await worker.report('A')).decision.reason, /Stale/)
  assert.equal(state.probes, 3)
})

test('the durable worker requires a generation and cannot report a pass from an incomplete attempt', async t => {
  const { open, target, state } = setup(t)
  let calls = 0
  const worker = open({ resolveTest: () => ++calls === 4 ? null : target })
  worker.enqueueOnce('A', job)
  delete target.generation
  assert.equal((await worker.processNext()).status, 'waiting')
  assert.equal(state.probes, 0)
  target.generation = 1
  state.now += 10
  const interrupted = await worker.processNext()
  assert.equal(interrupted.envelope.statement.result.status, 'pass')
  assert.equal(interrupted.status, 'waiting')
  assert.equal((await worker.report('A')).decision.conclusion, null)
  state.now += 10
  assert.equal((await worker.processNext()).decision.conclusion, 'success')
  assert.equal(state.probes, 6)
})

test('a retry cannot reset the original deadline or prevent other work', async t => {
  const { open, close, state } = setup(t)
  const worker = open({ deadlineMs: 8, resolveTest: () => { throw Error('offline') } })
  worker.enqueueOnce('A', job)
  assert.equal((await worker.processNext()).nextAttemptAt, 1008)
  close(worker)
  const resumed = open()
  resumed.enqueueOnce('B', { ...job, checkSuiteId: 82 })
  assert.equal((await resumed.processNext()).decision.checkSuiteId, 82)
  state.now = 1008
  const expired = await resumed.processNext()
  assert.equal(expired.key, 'A')
  assert.equal(expired.status, 'completed')
  assert.equal(expired.decision.status, 'inconclusive')
  assert.equal(expired.decision.conclusion, 'failure')
  assert.equal((await resumed.report('A')).decision.releaseAuthorized, false)
  assert.equal(state.probes, 3)
})

test('a late lease holder cannot overwrite a replacement or report its verdict', async t => {
  const { open, target, state } = setup(t)
  const paused = Promise.withResolvers()
  const first = open({ resolveTest: () => paused.promise })
  const second = open()
  first.enqueueOnce('A', job)
  const late = first.processNext()
  assert.deepEqual(await second.processNext(), { status: 'busy', nextAttemptAt: 1050 })
  state.now += 50
  const replacement = await second.processNext()
  assert.equal(replacement.attempts, 2)
  assert.equal(replacement.decision.status, 'pass')
  paused.resolve(target)
  const losing = await late
  assert.equal(losing.status, 'superseded')
  assert.equal(losing.decision, undefined)
  assert.deepEqual(await first.report('A'), replacement)
})

test('an independent policy scope cannot consume the pending job or replace its baseline', async t => {
  const { open, state } = setup(t, { source: '@warn', listPrice: 325000 })
  const worker = open()
  assert.throws(() => worker.enqueueOnce('A', { ...job, profileSha256: sha256('proposed') }), /policy/)
  assert.equal(worker.enqueueOnce('A', { ...job, command: 'ignore' }), true)
  const changed = open({ policy: { ...policy, runtimeDigest: sha256('replacement') } })
  assert.equal(await changed.report('A'), null)
  assert.deepEqual(await changed.processNext(), { status: 'empty' })
  const { job: stored, decision, envelope } = await worker.processNext()
  assert.deepEqual(stored, job)
  assert.equal(decision.conclusion, 'failure')
  assert.equal(decision.status, 'fail')
  assert.equal(envelope.statement.result.policyStatus, 'fail')
  assert.deepEqual(envelope.statement.result.failed, ['homes-update/listing', 'homes-update/mcp'])
  assert.equal(state.probes, 3)
})
