// Recheck source identities. Historical control results cannot grant eligibility
// for any current deployment. This command performs no remote or data work.
import assert from 'node:assert/strict'
import { assemble, versionId } from './prepare.mjs'
import { certify } from './certify.mjs'
import profile from './profile.json' with { type: 'json' }
import record from './evidence.json' with { type: 'json' }

const obligations = {
  type: [
    'Conformance.refineStep',
    ['lookup', 'laterSelection', 'clear'],
    'HTTP encoding and parser',
  ],
  sameRecord: [
    'RecordProgram.sound',
    ['provenance', 'lookup', 'audit'],
    'truthful source, unique IDs and workspace routing',
  ],
  oneCommit: [
    'Conformance.history',
    ['lostReply', 'conflict', 'stale', 'race', 'audit'],
    'serial atomic storage and a consistent initial ledger',
  ],
  originalReceipt: [
    'Conformance.recovery',
    ['lostReply', 'firstRetry', 'clear', 'controls'],
    'durable first receipt and exact intent encoding',
  ],
  preserveLaterSelection: [
    'Conformance.recovery',
    ['laterSelection', 'firstRetry', 'clear'],
    'accurate current read and stable edition',
  ],
  deniedNoEffect: [
    'RecordProgram.refusals',
    ['lookup', 'withdraw', 'audit'],
    'trusted current grant and scope check',
  ],
}

assert.equal(record.status, 'historical')
assert.deepEqual(
  record.releases.map((r) => r.manifest.name),
  Object.keys(profile.providers)
)
const [first, last] = record.releases
assert.equal(record.controls.previousSubject.presented, first.manifest.subject)
assert.equal(record.controls.previousSubject.subject, last.manifest.subject)
assert.equal(record.controls.previousSubject.status, 'refused')
assert.notEqual(first.manifest.version, last.manifest.version)
assert.notEqual(first.manifest.program, last.manifest.program)
assert.notEqual(first.manifest.contract, last.manifest.contract)
assert.notEqual(first.manifest.build, last.manifest.build)

for (const release of record.releases) {
  const { name, version } = release.manifest
  assert.match(version, versionId)
  const { artifact, report } = await certify(name)
  assert.equal(report.contract, release.manifest.contract)
  assert.equal(report.proof.subject, release.manifest.program)
  assert.equal(report.modelChallenge, record.modelChallenge)
  assert.equal(report.proof.challenge, release.manifest.challenge)
  assert.deepEqual(
    report.controls.map((c) => c.challenge),
    release.manifest.refutations
  )
  let manifest = 'proof inputs only'
  if (process.env.TEST_NAME) {
    const built = await assemble(name, process.env.TEST_NAME, version)
    assert.deepEqual(built.manifest, { ...record.shared, ...release.manifest })
    manifest = 'all source and configuration pins'
  }
  const observations = release.runs.map((run) => {
    assert.equal(run.status, 'pass')
    assert.equal(run.phase, 'complete')
    assert.deepEqual(run.counts, profile.checksByPhase)
    assert.equal(
      run.checks,
      run.counts.reduce((s, n) => s + n, 0)
    )
    assert.equal(run.confirmed, profile.providers[name].records)
    assert.deepEqual(
      [run.details, run.restarts, run.races, run.commits, run.rejected],
      [2, 1, 1, 4, 3]
    )
    assert.equal(run.expires, run.at + profile.expiresAfterMs)
    const retired = release === first ? last.deployed : record.restored.at
    assert(run.at >= Date.parse(release.deployed) && run.at < Date.parse(retired))
    return {
      at: run.at,
      checks: run.checks,
      status: run.status,
      ended: Math.min(run.expires, Date.parse(retired)),
    }
  })
  assert.equal(observations.length, 2)
  assert(observations[0].at < observations[1].at)
  const origin = artifact.contract.uses[profile.verb].origins
  const claims = Object.values(profile.claims)
    .flatMap((set) => Object.keys(set))
    .map((id) => {
      const rule = id.slice(profile.verb.length + 1)
      const [theorem, phases, dependency] = obligations[rule]
      for (const phase of phases) assert(profile.checks.includes(phase))
      return {
        id,
        origin: rule === 'type' ? 'Record.select(id)' : origin[rule],
        theorem,
        phases,
        dependency,
      }
    })
  console.log(
    JSON.stringify({
      name,
      manifest,
      contract: report.contract,
      providerOrigin: origin.provider,
      program: report.proof.subject,
      certificate: report.proof.challenge,
      theorem: report.proof.theorem,
      composition: report.composition,
      implementation: report.implementation,
      currentDeployment: 'unverified',
      historical: { subject: release.manifest.subject, version, observations },
      claims,
    })
  )
}
