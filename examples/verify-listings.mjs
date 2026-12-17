/**
 * Local, unsigned example. Use Node 22.19+ with built api.qa and Vemi checkouts.
 * Import only trusted code. The profile SHA-256 comes from the acceptance owner.
 *
 *   npm run build
 *   export LISTINGS_DIR="$(cd ../api-startups/research/2026-12-16/listings && pwd)"
 *   node examples/verify-listings.mjs "$LISTINGS_DIR" "$PROFILE_SHA256"
 *   node --test examples/verify-listings.test.mjs
 *
 * A clean exit requires 18 checks and detection of both stale values. Empty
 * snapshots test lookup behavior. Expiry scheduling and payment are out of scope.
 */
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gradePinned } from '../dist/src/local.js'
import { checks, complete, names, pinnedProfiles, sha256 } from './listings-profiles.mjs'

async function grade(target, profile, onReport, stale = false) {
  if (typeof target !== 'function') throw new Error('Expected an in-process listing handler')
  const text = JSON.stringify(profile)
  const report = await gradePinned(target, text, { seed: 1, expectedDigest: sha256(text) })
  if (report.mode !== 'local' || !complete(report.requirements, 'id', checks)) {
    throw new Error('Incomplete local result for ' + profile.name)
  }
  const verdicts = Object.fromEntries(report.requirements.map(row => [row.id, row.verdict]))
  const result = { name: profile.name, digest: report.spec.digest, verdicts, passed: report.passed }
  onReport?.(report, { stale })
  return result
}

// The digital-specs adapter collects all ordinary verdicts for offline replay.
// Invalid inputs or incomplete grades always stop the run.
export async function verifyListings(directory, pin, bytes, onReport, { collectFailures = false } = {}) {
  const { profiles } = pinnedProfiles(pin, bytes)

  if (!isAbsolute(directory)) throw new Error('Supply an absolute listings directory')
  const { fixtures } = await import(pathToFileURL(join(directory, 'fixtures.ts')))
  const { handler } = await import(pathToFileURL(join(directory, 'preview.ts')))
  const results = []
  for (const name of names) {
    const [business, stage] = name.split('-')
    const def = fixtures.find(f => f.businessId === business)
    if (!def) throw new Error('Missing listing fixture for ' + business)
    const snapshot = stage === 'withdrawn' ? null : def[stage]
    const row = await grade(handler(def, snapshot), profiles.find(p => p.name === name), onReport)
    if (!collectFailures && (!row.passed || Object.values(row.verdicts).some(v => v !== 'pass'))) {
      throw new Error('Failed ' + name + ' ' + JSON.stringify(row.verdicts))
    }
    results.push(row)
  }
  // Deliberately serve the stale price against the exact same update contract.
  const homes = fixtures.find(f => f.businessId === 'homes')
  const update = profiles.find(p => p.name === 'homes-update')
  const staleControl = await grade(handler(homes, homes.first), update, onReport, true)
  const { listing, mcp, 'wrong-source': wrong } = staleControl.verdicts
  if (!collectFailures && (staleControl.passed !== false || listing !== 'fail' || mcp !== 'fail' || wrong !== 'pass')) {
    throw new Error('Expected stale HTTP and MCP values to fail, with source isolation intact')
  }
  return {
    mode: 'local unsigned advisory', pin, profiles: results, staleControl,
    passed: results.reduce((n, row) => n + Object.values(row.verdicts).filter(v => v === 'pass').length, 0),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , directory, pin] = process.argv
  try {
    if (!directory || !pin) throw new Error('Usage: node examples/verify-listings.mjs <absolute listings directory> <profile SHA-256>')
    console.log(JSON.stringify(await verifyListings(directory, pin), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
