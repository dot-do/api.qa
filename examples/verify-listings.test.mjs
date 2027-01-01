import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { verifyListings } from './verify-listings.mjs'

const pin = '411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd'
const missing = '/no-such-directory/listings'

test('a wrong pin or weakened file fails before importing a target', async () => {
  await assert.rejects(verifyListings(missing, '0'.repeat(64)), /profile pin mismatch/)
  const profiles = JSON.parse(readFileSync(new URL('./listings.profiles.json', import.meta.url)))
  profiles[0].requirements.pop()
  await assert.rejects(verifyListings(missing, pin, JSON.stringify(profiles)), /profile pin mismatch/)
})

test('an incomplete or repeated profile set cannot pass even with a matching digest', async () => {
  const profiles = JSON.parse(readFileSync(new URL('./listings.profiles.json', import.meta.url)))
  for (const incomplete of [
    profiles.slice(1),
    [profiles[1], ...profiles.slice(1)],
    [{ ...profiles[0], requirements: profiles[0].requirements.slice(1) }, ...profiles.slice(1)],
  ]) {
    const bytes = JSON.stringify(incomplete)
    const digest = createHash('sha256').update(bytes).digest('hex')
    await assert.rejects(verifyListings(missing, digest, bytes), /expected six listing profiles/)
  }
})

const directory = process.env.LISTINGS_DIR
const runner = fileURLToPath(new URL('./verify-listings.mjs', import.meta.url))

test('grade HTTP, wrong-source and MCP for both businesses across all three snapshots', {
  skip: !directory && 'Set LISTINGS_DIR to the trusted local listings example',
}, () => {
  const report = JSON.parse(execFileSync(process.execPath, [runner, directory, pin]))
  assert.equal(report.mode, 'local unsigned advisory')
  assert.equal(report.pin, pin)
  assert.equal(report.passed, 18)
  assert.deepEqual(report.profiles.map(row => row.name), [
    'homes-first', 'homes-update', 'homes-withdrawn', 'jobs-first', 'jobs-update', 'jobs-withdrawn',
  ])
  for (const row of report.profiles) {
    assert.match(row.digest, /^[0-9a-f]{64}$/)
    assert.deepEqual(row.verdicts, { listing: 'pass', 'wrong-source': 'pass', mcp: 'pass' })
  }
})

test('the same pinned homes update rejects a handler returning the first price over HTTP and MCP', {
  skip: !directory && 'Set LISTINGS_DIR to the trusted local listings example',
}, async () => {
  const { profiles, staleControl } = await verifyListings(directory, pin)
  const update = profiles.find(row => row.name === 'homes-update')
  assert.deepEqual(staleControl, {
    name: 'homes-update', digest: update.digest, passed: false,
    verdicts: { listing: 'fail', 'wrong-source': 'pass', mcp: 'fail' },
  })
})
