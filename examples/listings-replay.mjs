import { verify } from '../../primitives.org.ai/packages/digital-specs/src/verify.mjs'
import { sha256 } from './listings-profiles.mjs'

// Read only the fields named by the pinned requirement. A missing capture,
// mismatched request or incomplete body cannot satisfy that requirement.
function project(items, requirement, baseUrl = 'https://local.test') {
  const matches = items.filter(item => item.role === 'pinned:' + requirement.id)
  if (matches.length !== 1) return
  const item = matches[0]
  if (item.error || item.method !== requirement.method || item.url !== baseUrl + requirement.path ||
      !Number.isInteger(item.status)) return
  const actual = { status: item.status }
  if (item.status !== requirement.expect.status || !requirement.expect.paths) return actual
  if (item.truncated || typeof item.body !== 'string') return
  let body
  try {
    body = JSON.parse(item.body)
  } catch {
    return
  }
  for (const { path } of requirement.expect.paths) {
    let value = body
    for (const key of path.split('.')) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return
      value = value[key]
    }
    // The pinned fields are scalars. Never serialize an entire nested payload.
    if (value !== null && typeof value === 'object') return
    actual[path] = value
  }
  return actual
}

// Only capture selected fields, independently of api.qa's passed/verdict flags.
function capture(profiles, reports) {
  const observations = []
  for (const profile of profiles) {
    const digest = sha256(JSON.stringify(profile))
    const matching = reports.filter(r => r.spec.name === profile.name && r.spec.digest === digest)
    const items = matching.length === 1 ? matching[0].evidence?.items ?? [] : []
    for (const requirement of profile.requirements) {
      const id = profile.name + '/' + requirement.id
      const actual = project(items, requirement)
      if (actual) observations.push({ id, actual })
    }
  }
  return observations
}

export function listingClaims(profiles) {
  const claims = []
  for (const profile of profiles) {
    for (const { id, expect: { status, paths = [] } } of profile.requirements) {
      const expected = { status, ...Object.fromEntries(paths.map(({ path, equals }) => [path, equals])) }
      claims.push({ id: profile.name + '/' + id, expected })
    }
  }
  return claims
}

function compare(profiles, observations) {
  const claims = listingClaims(profiles)
  const { status, passed, attested, checks } = verify({ claims, observations })
  const summary = { pass: 0, fail: 0, inconclusive: 0 }
  for (const check of checks) summary[check.status]++
  const failed = checks.filter(c => c.status === 'fail').map(c => c.id)
  const inconclusive = checks.filter(c => c.status === 'inconclusive').map(c => c.id)
  return { status, passed, attested, summary, failed, inconclusive, claims, observations }
}

// Both paths use the same comparisons. Embedded claims, counts and verdicts
// from a saved report never enter these calculations.
export function replayObservations(profiles, observations = [], staleObservations = []) {
  const replay = compare(profiles, observations)
  const update = profiles.find(p => p.name === 'homes-update')
  const first = profiles.find(p => p.name === 'homes-first')
  const control = compare([update], staleObservations)
  // Require the first price on both channels. Two arbitrary errors or an
  // outage must never count as detecting a stale response.
  const stale = compare([{ ...first, name: update.name }], staleObservations)
  const staleDetected = stale.passed && control.summary.pass === 1 && control.summary.fail === 2 &&
    control.failed.includes('homes-update/listing') && control.failed.includes('homes-update/mcp')
  return { ...replay, staleControl: control, staleDetected }
}

export function replayStatus(replay) {
  if (replay.staleDetected || replay.status === 'fail') return replay.status
  return replay.staleControl.summary.inconclusive ? 'inconclusive' : 'fail'
}

export function replayProfile(profile, items, baseUrl) {
  const observations = []
  for (const requirement of profile.requirements) {
    const actual = project(items, requirement, baseUrl)
    if (actual) observations.push({ id: profile.name + '/' + requirement.id, actual })
  }
  return compare([profile], observations)
}

export function replayListings(profiles, reports, controls = []) {
  const update = profiles.filter(p => p.name === 'homes-update')
  return replayObservations(profiles, capture(profiles, reports), capture(update, controls))
}
