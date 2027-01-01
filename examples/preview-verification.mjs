// The resolver belongs to api.qa. It looks up an authenticated platform
// deployment, never a URL from the pull request. Local demo only.
import { Observer } from '../dist/src/http.js'
import { verify } from '../../primitives.org.ai/packages/digital-specs/src/verify.mjs'
import { compileListingCases } from './digital-listings.mjs'
import { pinnedProfiles, sha256 } from './listings-profiles.mjs'
import { listingClaims, replayProfile } from './listings-replay.mjs'

const pending = reason => ({ status: 'inconclusive', reason, attested: false })

// Check correlation separately from the profile's selected listing fields.
function readReply(items) {
  const reply = items.find(item => item.role === 'pinned:mcp')
  if (!reply?.body || reply.error || reply.truncated) return undefined
  try {
    const message = JSON.parse(reply.body)
    if (!message?.result || typeof message.result !== 'object' || Array.isArray(message.result) ||
        'error' in message || typeof message.jsonrpc !== 'string' || !Number.isSafeInteger(message.id) ||
        ('isError' in message.result && typeof message.result.isError !== 'boolean')) return null
    return { jsonrpc: message.jsonrpc, id: message.id, isError: message.result.isError ?? false }
  } catch { return null }
}

export function previewSubject(job, policy) {
  if (job.execution !== 'preview' || policy.execution !== 'preview' ||
      ![job.repositoryId, job.appId, job.installationId, job.checkSuiteId].every(n => Number.isSafeInteger(n) && n > 0) ||
      job.repositoryId !== policy.repositoryId || job.appId !== policy.appId || job.installationId !== policy.installationId ||
      typeof job.headSha !== 'string' || !/^[a-f0-9]{40}$/.test(job.headSha) || /^0+$/.test(job.headSha) ||
      (policy.expectedHeadSha !== undefined && job.headSha !== policy.expectedHeadSha) ||
      ![policy.path, policy.namespace].every(s => typeof s === 'string' && s.trim()) ||
      typeof policy.runtimeDigest !== 'string' || !/^[a-f0-9]{64}$/.test(policy.runtimeDigest) ||
      job.profileSha256 !== policy.profileSha256) throw Error('Unknown check policy')
  const { profiles } = pinnedProfiles(policy.profileSha256)
  const profile = profiles.find(p => p.name === policy.profile)
  if (!profile) throw Error('Missing mandatory profile')
  const key = { repositoryId: job.repositoryId, headSha: job.headSha, namespace: policy.namespace, path: policy.path }
  return { key, profile }
}

// The durable resolver provides a generation as well as the content identity.
// A retired and reopened preview of the same bytes is a different subject.
export function matchesPreview(target, key, runtimeDigest) {
  const { receipt, source, generation } = target ?? {}
  if (!receipt || receipt.environment !== 'Test' || !Object.entries(key).every(([k, v]) => receipt[k] === v) ||
      (generation !== undefined && (!Number.isSafeInteger(generation) || generation < 1)) ||
      receipt.runtimeDigest !== runtimeDigest || typeof source !== 'string' || sha256(source) !== receipt.sourceDigest) return false
  const artifact = sha256(JSON.stringify([receipt.runtimeDigest, receipt.sourceDigest]))
  const deployment = sha256(JSON.stringify([key.repositoryId, key.headSha, key.namespace, key.path, artifact, 'Test']))
  return receipt.artifact === artifact && receipt.deployment === deployment
}

export function previewClaims(profile) {
  const request = profile.requirements.find(r => r.id === 'mcp')
  const isError = request.expect.paths.some(p => p.path === 'result.isError' && p.equals === true)
  return [
    ...listingClaims([profile]),
    { id: 'contract', expected: [profile] },
    { id: 'mcp-reply', expected: { jsonrpc: '2.0', id: request.body.id, isError } },
  ]
}

export async function inspectPreview(job, { policy, resolveTest, compileGherkin }) {
  const { key, profile } = previewSubject(job, policy)
  let target
  try { target = await resolveTest(key) }
  catch { return pending('Preview registry unavailable') }
  if (!target) return pending('Waiting for preview')
  if (!matchesPreview(target, key, policy.runtimeDigest)) return pending('Preview identity mismatch')
  const { source, fetch, generation, receipt: { deployment } } = target
  const result = await observeListingProfile({
    profile, source, uri: key.path, compileGherkin, baseUrl: 'https://local.test',
    fetcher: async (url, init) => {
      if (new URL(url).origin !== 'https://local.test') throw Error('Unexpected preview origin')
      const response = await fetch(new Request(url, init))
      if (response.status >= 300 && response.status < 400) throw Error('Unexpected preview redirect')
      return response
    },
  })
  let latest
  try { latest = await resolveTest(key) }
  catch { return pending('Preview registry unavailable') }
  if (!matchesPreview(latest, key, policy.runtimeDigest) || latest.receipt.deployment !== deployment ||
      latest.generation !== generation) return pending('Preview changed during verification')
  return {
    ...result, attested: false, environment: 'Test', headSha: job.headSha,
    ...(generation === undefined ? {} : { generation }), deployment, profileSha256: job.profileSha256,
  }
}

// The private Test registry and public URL transports share one observation
// plan. Each caller independently binds its deployment before and after it.
export async function observeListingProfile({ profile, source, uri, compileGherkin, baseUrl, fetcher }) {
  if (typeof fetcher !== 'function') throw Error('Missing listing transport')
  // Read the text again independently. Even if a proposal omits a check,
  // the behavior probes still come from the original approved profile.
  let compiled = null
  let lines
  try {
    const document = compileGherkin(source, { uri })
    compiled = compileListingCases(document)
    const c = document.cases[0]
    if (compiled.length === 1) {
      const [, , listing, isolated, mcp] = c.steps
      lines = { contract: c.scenarioLine ?? c.line, listing: listing.line, isolated: isolated.line, mcp: mcp.line }
    }
  } catch { /* Invalid or removed promises cannot weaken the baseline. */ }
  // This narrow profile requires exactly three static requests. Full API
  // discovery remains a separate check, run once per surface when required.
  const observer = new Observer({
    allowWrites: true, budget: 3, delayMs: 0, timeoutMs: 2000, maxBodyBytes: 16384,
    fetcher,
  })
  for (const { id, kind, method, path, body } of profile.requirements) {
    if (kind !== 'endpoint' || !(method === 'GET' && path.startsWith('/listings/') ||
          method === 'POST' && path === '/mcp' && body?.params?.name === 'listings_get')) {
      throw Error('Unsupported preview requirement')
    }
    await observer.observe('pinned:' + id, baseUrl + path, { method, body, accept: 'application/json' })
  }
  const evidence = replayProfile(profile, observer.items, baseUrl)
  const reply = readReply(observer.items)
  const replay = {
    claims: previewClaims(profile),
    observations: [...evidence.observations,
      { id: 'contract', actual: compiled },
      ...(reply === undefined ? [] : [{ id: 'mcp-reply', actual: reply }])],
  }
  const { status, checks } = verify(replay)
  const contractStatus = checks.find(c => c.id === 'contract').status
  const mcpReply = checks.find(c => c.id === 'mcp-reply').status
  const approvedPolicy = 'required'
  const proposedPolicy = compiled?.length === 1 ? compiled[0].proposedPolicy ?? 'required' : null
  const policyStatus = proposedPolicy === null ? 'inconclusive' : proposedPolicy === approvedPolicy ? 'pass' : 'fail'
  return {
    status, contractStatus, mcpReply, approvedPolicy, proposedPolicy, policyStatus, profile: profile.name,
    summary: evidence.summary, failed: evidence.failed, inconclusive: evidence.inconclusive,
    replay, ...(lines ? { lines } : {}),
  }
}
