import assert from 'node:assert/strict'
import { createHmac, generateKeyPairSync, randomUUID, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadPreviewRuntime } from '../../dotdo/poc/definition-preview/runtime.mjs'
import { sha256 } from './listings-profiles.mjs'
import { openTestApp } from './test-app.mjs'
import { checkName, testGitHub, testPolicy, testRepository } from './test-github.mjs'
import { openCheckWorker } from './worker.mjs'

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = rsa.privateKey.export({ type: 'pkcs8', format: 'pem' })
const evidence = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
const headSha = 'b'.repeat(40)
const identity = {
  appId: 17, installationId: 23, repositoryId: 1501210163, repository: testRepository,
  runtimeDigest: '0eaf3ed55a1e80d0a7908fb5402c16c0279485be23e9922ed68b88c4031c03e4',
}
const policy = testPolicy(identity)
const { repositoryId, appId, installationId, namespace, path, runtimeDigest } = policy
const suite = { id: 81, app: { id: appId }, repository: { id: repositoryId }, head_sha: headSha }
const pull = {
  state: 'open', base: { ref: 'main', repo: { id: repositoryId } }, head: { sha: headSha, repo: { id: repositoryId } },
}
const raw = readFileSync(new URL('../../platform/github/fixtures/homes.mdx', import.meta.url), 'utf8')
const runtime = process.env.PREVIEW_RUNTIME_BUNDLE && await loadPreviewRuntime({
  bundle: readFileSync(process.env.PREVIEW_RUNTIME_BUNDLE), expectedRuntimeDigest: runtimeDigest,
})

// Without a supplied bundle, exercise the documented parser boundary using
// this exact fixture's lines and phases. The full run uses the pinned MDXE.
function compile(source, { uri }) {
  const lines = source.split('\n')
  const steps = lines.flatMap((line, i) => {
    const match = line.trim().match(/^(Given|When|Then|And) (.+)$/)
    return match ? [{ line: i + 1, text: match[2], phase: match[1] === 'And' ? 'then' : match[1].toLowerCase() }] : []
  })
  return { uri, cases: [{
    name: 'Correction', line: lines.indexOf('  Scenario: Correction') + 1,
    tags: lines.map(l => l.trim()).filter(l => l.startsWith('@')), steps,
  }] }
}

function fakeGitHub() {
  const runs = []
  const patches = []
  const requests = []
  const state = { runs, patches, requests, pulls: [pull], suite, errors: [] }
  async function transport(url, init) {
    const { method, headers } = init
    const body = init.body && JSON.parse(init.body)
    requests.push({ method, url })
    assert.equal(init.redirect, 'error')
    if (url === 'https://api.github.com/app/installations/23/access_tokens') {
      const [header, data, signature] = headers.authorization.slice(7).split('.')
      assert.equal(verify('RSA-SHA256', Buffer.from(header + '.' + data), rsa.publicKey, Buffer.from(signature, 'base64url')), true)
      assert.equal(JSON.parse(Buffer.from(data, 'base64url')).iss, '17')
      assert.deepEqual(body, { repository_ids: [repositoryId], permissions: { checks: 'write', pull_requests: 'read' } })
      return Response.json({ token: 'test-installation', expires_at: new Date(Date.now() + 3600_000).toISOString() })
    }
    assert.equal(headers.authorization, 'Bearer test-installation')
    const prefix = 'https://api.github.com/repos/' + testRepository
    assert.ok(url.startsWith(prefix + '/'))
    const route = url.slice(prefix.length)
    if (route === '/pulls?state=open&base=main&per_page=100') return Response.json(state.pulls)
    if (route === '/commits/' + headSha + '/check-suites?app_id=17') return Response.json({ check_suites: state.noSuite ? [] : [suite] })
    if (route === '/commits/' + headSha + '/check-runs?app_id=17&filter=all&per_page=100') {
      return Response.json({ total_count: runs.length, check_runs: runs })
    }
    if (route === '/check-suites/81') return Response.json(state.suite)
    if (route === '/check-suites/81/check-runs?filter=all&per_page=100') {
      return Response.json({ total_count: runs.length, check_runs: runs })
    }
    if (method === 'POST' && route === '/check-runs') {
      assert.equal(body.status, 'in_progress')
      assert.equal(body.name, checkName)
      assert.equal(body.head_sha, headSha)
      const run = { ...body, id: runs.length + 1, app: suite.app, check_suite: { id: 81 } }
      runs.push(run)
      if (state.lostResponse) throw Error('Lost response')
      return Response.json(run)
    }
    const run = runs.find(row => route === '/check-runs/' + row.id)
    assert.ok(run, 'Unexpected GitHub request')
    if (method === 'PATCH') {
      patches.push(body)
      Object.assign(run, body)
    }
    return Response.json(run)
  }
  return { state, github: testGitHub({ policy, transport, pem, poll: true }) }
}

function scenario(t, source = raw) {
  const dir = mkdtempSync(join(tmpdir(), 'checks-test-'))
  const filename = join(dir, 'test.sqlite')
  const sourceDigest = sha256(source)
  const artifact = sha256(JSON.stringify([runtimeDigest, sourceDigest]))
  const deployment = sha256(JSON.stringify([repositoryId, headSha, namespace, path, artifact, 'Test']))
  const { state, github } = fakeGitHub()
  const secret = randomUUID()
  const target = {
    receipt: { repositoryId, headSha, namespace, path, runtimeDigest, sourceDigest, artifact, deployment, environment: 'Test' },
    source, generation: 1,
    async fetch(request) {
      const row = { id: 'demo-mls:701', listPrice: Number(source.match(/listPrice: (\d+)/)[1]) }
      if (request.method === 'POST') return Response.json({
        jsonrpc: '2.0', id: (await request.json()).id, result: { structuredContent: row },
      })
      return request.url.endsWith('demo-mls%3A701') ? Response.json(row) : new Response(null, { status: 404 })
    },
  }
  const logs = []
  let app
  function open() {
    app?.close()
    const worker = openCheckWorker({
      filename, policy, ...evidence, compileGherkin: runtime?.compileGherkin ?? compile,
      resolveTest: () => state.offline ? null : target, now: () => state.now ?? 1000,
    })
    app = openTestApp({
      filename, worker, policy, github, secret, log: line => logs.push(line),
      onError: (phase, error) => state.errors.push({ phase, error }),
    })
    return app
  }
  function webhook(action = 'requested', delivery = randomUUID(), key = secret) {
    const body = JSON.stringify({ action, check_suite: suite, installation: { id: installationId }, repository: suite.repository })
    return app.receive(new Request('http://127.0.0.1/github/checks', { method: 'POST', body, headers: {
      'x-github-event': 'check_suite', 'x-github-delivery': delivery,
      'x-hub-signature-256': 'sha256=' + createHmac('sha256', key).update(body).digest('hex'),
    } }))
  }
  t.after(() => { app?.close(); rmSync(dir, { recursive: true, force: true }) })
  return { open, state, webhook, logs, target }
}

test('the private fixture excludes all other repositories, forks and non-main PRs', async t => {
  assert.throws(() => testPolicy({ ...identity, repositoryId: 1 }))
  assert.throws(() => testPolicy({ ...identity, repository: 'someone/else' }))
  const { open, state } = scenario(t)
  state.pulls = [
    { ...pull, base: { ...pull.base, ref: 'other' } }, { ...pull, head: { ...pull.head, repo: { id: 99 } } },
    { ...pull, state: 'closed' }, { ...pull, head: { ...pull.head, sha: 'main' } },
  ]
  const app = open()
  assert.equal(await app.poll(), 0)
  assert.equal(await app.tick(), 'empty')
  assert.equal(state.requests.length, 2)
})

test('signed webhook and polling share a job, restart resumes one check, explicit rerun is separate', async t => {
  const { open, state, webhook, logs } = scenario(t)
  const app = open()
  assert.equal((await webhook('requested', randomUUID(), 'wrong')).status, 401)
  assert.equal((await webhook()).status, 202)
  assert.equal(await app.poll(), 0)
  state.offline = true
  assert.equal(await app.tick(), 'waiting')
  assert.deepEqual(state.errors, [])
  assert.equal(state.runs[0].status, 'in_progress')
  state.now = 3000
  state.offline = false
  const resumed = open()
  assert.equal(await resumed.tick(), 'completed')
  assert.deepEqual(state.errors, [])
  assert.equal(state.runs[0].conclusion, 'success')
  assert.match(state.runs[0].output.title, /5\/5/)
  assert.match(state.runs[0].output.summary, /does not authorize a release/)
  assert.equal(JSON.parse(logs[0]).releaseAuthorized, false)
  assert.equal(await resumed.poll(), 0)
  assert.equal(await resumed.tick(), 'empty')
  assert.equal(state.patches.length, 1)
  const id = randomUUID()
  assert.equal((await webhook('rerequested', id)).status, 202)
  assert.equal((await webhook('rerequested', id)).status, 200)
  assert.equal(await resumed.tick(), 'completed')
  assert.equal(state.patches.length, 2)
  assert.equal(state.runs.length, 2)
})

test('failed contract and both stale prices have distinct, line-bound diagnostics', async t => {
  const { open, state } = scenario(t, raw.replace('  Scenario:', '  @warn\n  Scenario:').replace('listPrice: 319000', 'listPrice: 325000'))
  const app = open()
  assert.equal(await app.poll(), 1)
  assert.equal(await app.tick(), 'completed')
  assert.deepEqual(state.errors, [])
  const { conclusion, output } = state.patches[0]
  assert.equal(conclusion, 'failure')
  assert.match(output.title, /2\/5/)
  assert.match(output.summary, /proposed @warn/)
  assert.equal(output.summary.match(/expected 319000, observed 325000/g)?.length, 2)
  assert.deepEqual(output.annotations.map(a => a.start_line).sort(), [19, 22, 24])
  assert.ok(output.annotations.every(a => a.path === path && a.annotation_level === 'failure'))
})

test('a lost create response is reconciled, with no stale success after a generation change', async t => {
  const { open, state, target } = scenario(t)
  state.lostResponse = true
  const app = open()
  await app.poll()
  await app.tick()
  assert.equal(state.errors[0].error.message, 'Lost response')
  assert.equal(state.runs.length, 1)
  target.generation++
  await open().tick()
  assert.equal(state.patches.length, 0)
  state.now = 61_000
  await open().tick()
  assert.equal(state.runs.length, 1)
  assert.equal(state.patches[0].conclusion, 'failure')
  assert.match(state.patches[0].output.title, /unavailable/)
})

test('a wrong suite from GitHub stops before any check creation', async t => {
  const { open, state } = scenario(t)
  state.suite = { ...suite, app: { id: 999 } }
  const app = open()
  await app.poll()
  await app.tick()
  assert.match(state.errors[0].error.message, /identity/)
  assert.equal(state.runs.length, 0)
})

test('an open PR without a suite gets one initial check, including after an interrupted POST', async t => {
  const { open, state } = scenario(t)
  state.noSuite = true
  state.lostResponse = true
  await assert.rejects(open().poll(), /Lost response/)
  const app = open()
  assert.equal(await app.poll(), 1)
  await app.tick()
  assert.deepEqual(state.errors, [])
  assert.equal(state.runs.length, 1)
  assert.equal(state.patches[0].conclusion, 'success')
})
