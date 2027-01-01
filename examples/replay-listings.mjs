// Offline replay. Inputs from the report are data only. Never import the
// compiler, the target, the collection runtime or any path given in the file.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { pinnedProfiles } from './listings-profiles.mjs'
import { replayObservations, replayStatus } from './listings-replay.mjs'

function summary({ status, summary, failed, inconclusive }) {
  return { status, summary, failed, inconclusive }
}

export function replayReport(report, pin) {
  const { profiles } = pinnedProfiles(pin)
  if (report?.pin !== pin) throw Error('Report pin mismatch')
  const replay = replayObservations(profiles, report.replay?.observations, report.replay?.staleControl?.observations)
  return {
    pin, attested: false, ...summary(replay), status: replayStatus(replay),
    staleDetected: replay.staleDetected, staleControl: summary(replay.staleControl),
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [, , file, pin] = process.argv
    if (process.argv.length !== 4 || !file || !pin) {
      throw Error('Usage: node examples/replay-listings.mjs <report.json> <profile SHA-256>')
    }
    const result = replayReport(JSON.parse(readFileSync(file, 'utf8')), pin)
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = { pass: 0, fail: 1, inconclusive: 2 }[result.status]
  } catch (error) {
    console.error('Cannot replay', JSON.stringify(error.message))
    process.exitCode = 2
  }
}
