// Local dry run of the two stages of an api.qa check. There is no GitHub
// transport here. A Test signature authenticates this simulation only.
import { canonicalJson } from '../dist/src/digest.js'
import { VERIFIER_VERSION } from '../dist/src/verify.js'
import { verify } from '../../primitives.org.ai/packages/digital-specs/src/verify.mjs'
import { inspectPreview, matchesPreview, previewClaims, previewSubject } from './preview-verification.mjs'

const format = 'api.qa/test-preview-check@1'
const maxAge = 60_000
const bytes = statement => new TextEncoder().encode(canonicalJson(statement))
const clock = time => Number.isSafeInteger(time) && time >= 0

// Only the api.qa job and trusted policy select the run. The platform
// installation has its own ID and is never the identity of the verifier.
function subject(job, policy, key) {
  return {
    ...key, appId: job.appId, installationId: job.installationId, checkSuiteId: job.checkSuiteId,
    environment: 'Test', verifierVersion: VERIFIER_VERSION, runtimeDigest: policy.runtimeDigest, profile: policy.profile,
    profileSha256: policy.profileSha256, approvedPolicy: 'required',
  }
}

/** Collect first-hand evidence. Never sign a report or verdict supplied by the caller. */
export async function runPreviewCheck(job, {
  policy, resolveTest, compileGherkin, privateKey, now = Date.now, ttlMs = maxAge,
}) {
  const { key } = previewSubject(job, policy)
  const observedAt = now()
  if (!clock(observedAt) || !Number.isSafeInteger(ttlMs) || ttlMs <= 0 || ttlMs > maxAge ||
      !clock(observedAt + ttlMs)) throw Error('Invalid Test observation window')
  const result = await inspectPreview(job, { policy, resolveTest, compileGherkin })
  const statement = {
    format, subject: subject(job, policy, key), observedAt, expiresAt: observedAt + ttlMs, result,
  }
  const signature = privateKey
    ? Buffer.from(await crypto.subtle.sign('Ed25519', privateKey, bytes(statement))).toString('base64')
    : null
  return { statement, signature }
}

/**
 * Project a proposed conclusion for the same queued check only. An unknown
 * result waits until the operator's deadline, then blocks. No disposition
 * emitted by this pilot can approve a release or update a GitHub check.
 */
export async function verifyPreviewCheck(envelope, {
  job, policy, publicKey, resolveTest, now = Date.now, deadlineMs,
}) {
  const local = { dryRun: true, releaseAuthorized: false }
  function pending(reason) {
    const timeout = deadlineMs !== undefined && (!clock(deadlineMs) || now() >= deadlineMs)
    return { ...local, status: 'inconclusive', reason, conclusion: timeout ? 'failure' : null }
  }
  if (!publicKey || typeof envelope?.signature !== 'string') return pending('Missing trusted signature')
  try {
    const statement = structuredClone(envelope.statement)
    const signature = Buffer.from(envelope.signature, 'base64')
    if (signature.toString('base64') !== envelope.signature ||
        !await crypto.subtle.verify('Ed25519', publicKey, signature, bytes(statement))) {
      return pending('Invalid Test signature')
    }
    const { key, profile } = previewSubject(job, policy)
    if (statement.format !== format || canonicalJson(statement.subject) !== canonicalJson(subject(job, policy, key))) {
      return pending('Check subject mismatch')
    }
    const { observedAt, expiresAt, result } = statement
    if (result.status === 'inconclusive') return pending(result.reason ?? 'Missing mandatory evidence')
    if (result.attested !== false || result.environment !== 'Test' || result.headSha !== job.headSha ||
        result.profileSha256 !== policy.profileSha256 || result.profile !== policy.profile) {
      return pending('Observation identity mismatch')
    }
    // Rebuild all five comparisons with the acceptance owner's original pin.
    const replay = verify({ claims: previewClaims(profile), observations: result.replay.observations })
    if (replay.status !== result.status || replay.status === 'inconclusive') return pending('Replay mismatch')
    const latest = await resolveTest(key)
    if (!matchesPreview(latest, key, policy.runtimeDigest) || latest.receipt.deployment !== result.deployment ||
        latest.generation !== result.generation) return pending('Missing or superseded deployment')
    const at = now()
    if (!clock(at) || !clock(observedAt) || !clock(expiresAt) || at < observedAt ||
        expiresAt - observedAt > maxAge || at >= expiresAt) return pending('Stale Test evidence')
    if (deadlineMs !== undefined && (!clock(deadlineMs) || at >= deadlineMs)) return pending('Check deadline elapsed')
    return {
      ...local, status: replay.status, conclusion: replay.passed ? 'success' : 'failure',
      headSha: job.headSha, deployment: result.deployment, checkSuiteId: job.checkSuiteId,
    }
  } catch {
    return pending('Invalid check evidence or unavailable preview registry')
  }
}
