import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { planGitHubCheck, receiveGitHubCheck } from './github-check.mjs'

const headSha = 'b'.repeat(40)
const policy = {
  appId: 17, installationId: 23, repositoryId: 42, execution: 'worker',
  profileSha256: '411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd',
}
const delivery = {
  event: 'check_suite', deliveryId: '8f638b34-36fc-4103-8cc5-796e888eb136',
  payload: {
    action: 'requested', installation: { id: 23 }, repository: { id: 42 },
    check_suite: { id: 81, app: { id: 17 }, head_sha: headSha },
  },
}

test('only a queued check and a policy-bound job survive untrusted extra fields', () => {
  const input = structuredClone(delivery)
  Object.assign(input.payload, { profileSha256: 'a'.repeat(64), execution: 'preview', command: 'ignore' })
  Object.assign(input.payload.check_suite, { status: 'completed', conclusion: 'success', url: 'https://invalid.test' })
  assert.deepEqual(planGitHubCheck(input, policy), {
    dedupeKey: 'github:17:' + delivery.deliveryId,
    check: { name: 'api.qa / behavior', head_sha: headSha, status: 'queued' },
    job: { ...policy, checkSuiteId: 81, headSha },
  })
})

test('redelivery keeps its key and a new suite rerequest may use the approved preview policy', () => {
  const first = planGitHubCheck(delivery, policy)
  assert.deepEqual(planGitHubCheck(structuredClone(delivery), policy), first)
  const retry = structuredClone(delivery)
  retry.deliveryId = '80be9fca-afd0-45a6-9311-87ed65a5d684'
  retry.payload.action = 'rerequested'
  const next = planGitHubCheck(retry, { ...policy, execution: 'preview' })
  assert.notEqual(next.dedupeKey, first.dedupeKey)
  assert.deepEqual(next.check, first.check)
  assert.equal(next.job.execution, 'preview')
})

test('unrelated deliveries and completion notifications are ignored', () => {
  assert.equal(planGitHubCheck({ ...delivery, event: 'check_run' }, policy), null)
  assert.equal(planGitHubCheck({ event: 'check_suite', payload: { action: 'completed' } }, policy), null)
})

test('missing identities, cross-repository deliveries, mutable refs and invalid policies are rejected', () => {
  for (const override of [
    { appId: 18 }, { installationId: 24 }, { repositoryId: 43 }, { expectedHeadSha: 'f'.repeat(40) },
    { profileSha256: undefined }, { profileSha256: headSha }, { execution: 'https://invalid.test' },
  ]) assert.throws(() => planGitHubCheck(delivery, { ...policy, ...override }))
  for (const head_sha of ['main', 'b'.repeat(7), '0'.repeat(40), [headSha]]) {
    const input = structuredClone(delivery)
    input.payload.check_suite.head_sha = head_sha
    assert.throws(() => planGitHubCheck(input, policy), /head SHA/)
  }
  assert.throws(() => planGitHubCheck({ ...delivery, deliveryId: '' }, policy), /delivery ID/)
  assert.throws(() => planGitHubCheck(delivery, {}), /Unexpected/)
})

const endpoint = 'https://api.qa.invalid/github/checks'
const secret = randomUUID()
const raw = JSON.stringify({ ...delivery.payload, note: 'façade ☕' }, null, 2) + '\n'
const sign = body => 'sha256=' + createHmac('sha256', secret).update(body).digest('hex')
function signedRequest(body = raw, signature = sign(body)) {
  return new Request(endpoint, {
    method: 'POST', body,
    headers: {
      'Content-Type': 'application/json', 'X-Hub-Signature-256': signature,
      'X-GitHub-Event': delivery.event, 'X-GitHub-Delivery': delivery.deliveryId,
    },
  })
}

test('verified POST passes only the planned job to an atomic queue and acknowledges duplicates', async () => {
  const jobs = new Map()
  async function enqueueOnce(key, job) {
    if (jobs.has(key)) return false
    jobs.set(key, job)
    return true
  }
  const options = { secret, policy: { ...policy, execution: 'preview' }, enqueueOnce }
  const plan = planGitHubCheck(delivery, options.policy)
  const accepted = await receiveGitHubCheck(signedRequest(), options)
  assert.equal(accepted.status, 202)
  assert.deepEqual(await accepted.json(), { status: 'queued', check: plan.check })
  const duplicate = await receiveGitHubCheck(signedRequest(), options)
  assert.equal(duplicate.status, 200)
  assert.deepEqual(await duplicate.json(), { status: 'duplicate' })
  assert.deepEqual([...jobs], [[plan.dedupeKey, plan.job]])
})

test('invalid signatures and changed bytes fail before JSON parsing or queueing', async () => {
  let calls = 0
  const options = { secret, policy, enqueueOnce: () => { calls++ } }
  const missing = signedRequest()
  missing.headers.delete('X-Hub-Signature-256')
  for (const req of [missing, signedRequest(raw, 'bad'), signedRequest(raw.trim(), sign(raw)),
    signedRequest('{', sign(raw)), signedRequest(raw, sign(raw + ' '))]) {
    assert.equal((await receiveGitHubCheck(req, options)).status, 401)
  }
  assert.equal((await receiveGitHubCheck(signedRequest('{'), options)).status, 400)
  const malformed = signedRequest()
  malformed.headers.delete('X-GitHub-Delivery')
  assert.equal((await receiveGitHubCheck(malformed, options)).status, 400)
  assert.equal(calls, 0)
})

test('unsupported method, missing configuration, unrelated events and policy mismatches never enqueue', async () => {
  let calls = 0
  const options = { secret, policy, enqueueOnce: () => { calls++ } }
  const get = await receiveGitHubCheck(new Request(endpoint), options)
  assert.equal(get.status, 405)
  assert.equal(get.headers.get('Allow'), 'POST')
  for (const override of [{ secret: undefined }, { secret: ' ' }, { policy: null }, { enqueueOnce: null }]) {
    assert.equal((await receiveGitHubCheck(signedRequest(), { ...options, ...override })).status, 503)
  }
  const wrong = { ...options, policy: { ...policy, appId: 18 } }
  assert.equal((await receiveGitHubCheck(signedRequest(), wrong)).status, 403)
  const other = signedRequest()
  other.headers.set('X-GitHub-Event', 'check_run')
  assert.equal((await receiveGitHubCheck(other, options)).status, 204)
  assert.equal((await receiveGitHubCheck(signedRequest('{"action":"completed"}'), options)).status, 204)
  assert.equal(calls, 0)
})

test('failed or unconfirmed queue writes cannot return an acknowledgement', async () => {
  for (const enqueueOnce of [async () => { throw Error('queue failure') }, async () => undefined]) {
    const reply = await receiveGitHubCheck(signedRequest(), { secret, policy, enqueueOnce })
    assert.equal(reply.status, 503)
    assert.equal(await reply.text(), '')
  }
})

test('private manifest template uses reserved URLs and requests only the check suite permission and event', () => {
  const app = JSON.parse(readFileSync(new URL('./github-app-manifest.json', import.meta.url)))
  assert.equal(app.public, false)
  assert.equal(app.hook_attributes.url, endpoint)
  for (const url of [app.url, app.redirect_url, app.hook_attributes.url]) {
    assert.equal(new URL(url).origin, 'https://api.qa.invalid')
  }
  assert.deepEqual(app.default_permissions, { checks: 'write' })
  assert.deepEqual(app.default_events, ['check_suite'])
})
