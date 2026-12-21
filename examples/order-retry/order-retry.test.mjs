import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { sha256Hex } from '../../dist/src/digest.js'
import { leanVersion } from '../implicit/proof.mjs'
import { transactionChallenge } from '../implicit/transaction.mjs'

const root = resolve(process.env.PRIMITIVES ?? '../primitives.org.ai')
const baseDigest = '62327d5e6a745f6bd151cfc022d562b5c6ac09b1e85a72da6290b4f71d7103a7'

test('order identity composes with the pinned grant proof and refutes three bad bindings', async () => {
  const base = await transactionChallenge(root)
  assert.equal(await sha256Hex(base), baseDigest, 'Review the changed transaction proof')
  const input = base + readFileSync(new URL('OrderRetry.lean', import.meta.url), 'utf8')
  assert.ok(leanVersion(), 'Lean 4.24.0 required')
  const run = spawnSync(process.env.LEAN ?? 'lean', ['--stdin', '-DwarningAsError=true'], {
    input,
    encoding: 'utf8',
    timeout: 20000,
  })
  assert.equal(run.status, 0, run.error?.message ?? (run.stderr || run.stdout))
  const names = [
    'verifiedTransaction',
    'OrderRetry.composition',
    'OrderRetry.reusable',
    'OrderRetry.acceptsOrder',
    'OrderRetry.rejectsAttempt',
    'OrderRetry.rejectsTenant',
    'OrderRetry.rejectsLocalId',
  ]
  assert.deepEqual(
    run.stdout.trim().split(/\r?\n/),
    names.map((name) => `'${name}' depends on axioms: [propext, Classical.choice, Quot.sound]`)
  )
})
