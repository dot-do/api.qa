// Pure planner for an already authenticated GitHub App delivery. The caller
// supplies policy independently and must reserve the dedupe key durably.
const id = value => Number.isSafeInteger(value) && value > 0
const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function planGitHubCheck({ event, deliveryId, payload }, policy) {
  if (event !== 'check_suite' || !['requested', 'rerequested'].includes(payload?.action)) return null
  if (typeof deliveryId !== 'string' || !guid.test(deliveryId)) throw Error('Invalid delivery ID')

  const { appId, installationId, repositoryId, profileSha256, execution } = policy ?? {}
  const suite = payload.check_suite
  if (![appId, installationId, repositoryId, suite?.id].every(id) ||
      suite.app?.id !== appId || payload.installation?.id !== installationId ||
      payload.repository?.id !== repositoryId) throw Error('Unexpected GitHub App, installation, repository or suite')

  const headSha = suite.head_sha
  if (typeof headSha !== 'string' || !/^[0-9a-f]{40}$/.test(headSha) || /^0+$/.test(headSha) ||
      (policy.expectedHeadSha !== undefined && policy.expectedHeadSha !== headSha)) {
    throw Error('Invalid or unexpected head SHA')
  }
  if (typeof profileSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(profileSha256) ||
      !['worker', 'preview'].includes(execution)) throw Error('Invalid verification policy')

  return {
    dedupeKey: 'github:' + appId + ':' + deliveryId.toLowerCase(),
    check: { name: 'api.qa / behavior', head_sha: headSha, status: 'queued' },
    job: { appId, installationId, repositoryId, checkSuiteId: suite.id, headSha, profileSha256, execution },
  }
}

// Web Crypto verifies the original bytes before any decoding or JSON parsing.
async function authentic(secret, signature, bytes) {
  if (!signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const mac = Uint8Array.from(signature.slice(7).match(/../g), pair => parseInt(pair, 16))
  return crypto.subtle.verify('HMAC', key, mac, bytes)
}

// enqueueOnce must atomically reserve the delivery and persist the job.
// The receiver never calls GitHub, executes a target or issues a conclusion.
export async function receiveGitHubCheck(request, { secret, policy, enqueueOnce } = {}) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  if (typeof secret !== 'string' || !secret.trim() || !policy || typeof enqueueOnce !== 'function') {
    return new Response(null, { status: 503 })
  }
  const bytes = await request.arrayBuffer().catch(() => null)
  if (!bytes) return new Response(null, { status: 400 })
  if (!await authentic(secret, request.headers.get('X-Hub-Signature-256'), bytes)) {
    return new Response(null, { status: 401 })
  }
  const event = request.headers.get('X-GitHub-Event')
  const deliveryId = request.headers.get('X-GitHub-Delivery')
  if (!event || !guid.test(deliveryId)) return new Response(null, { status: 400 })
  let payload
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return new Response(null, { status: 400 })
  }
  if (event === 'check_suite' && typeof payload?.action !== 'string') return new Response(null, { status: 400 })
  let plan
  try {
    plan = planGitHubCheck({ event, deliveryId, payload }, policy)
  } catch {
    return new Response(null, { status: 403 })
  }
  if (!plan) return new Response(null, { status: 204 })
  try {
    const added = await enqueueOnce(plan.dedupeKey, plan.job)
    if (added === false) return Response.json({ status: 'duplicate' })
    if (added === true) return Response.json({ status: 'queued', check: plan.check }, { status: 202 })
  } catch {
    // Avoid exposing queue details or acknowledging a failed write.
  }
  return new Response(null, { status: 503 })
}
