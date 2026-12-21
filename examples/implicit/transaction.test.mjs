import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { checkLean } from './proof.mjs'
import { capture, replay, subject } from './report.mjs'
import { transactionChallenge, proveTransaction } from './transaction.mjs'

const root = resolve(process.env.PRIMITIVES ?? '../primitives.org.ai')

test('Lean checks the exact executed transaction against the verifier policy for every delivery history', async () => {
  const program = await transactionChallenge(root)
  assert.match(program, /def grant \(table input : Json\)/)
  assert.match(program, /theorem verifiedTransaction : TransactionRefines/)
  const result = await proveTransaction(root)
  assert.equal(result.status, 'proved', JSON.stringify(result))
  assert.equal(result.theorem, 'verifiedTransaction')
  assert.equal(result.scope, 'GrantProgram.grant under executeSQL')
  assert.ok(result.assumptions.some((s) => s.includes('serial')))
  assert.ok(result.assumptions.some((s) => s.includes('rollback')))
  assert.ok(result.assumptions.some((s) => s.includes('authority')))
  assert.ok(result.assumptions.some((s) => s.includes('I/O')))
  assert.match(result.source, /^[0-9a-f]{64}$/)
  assert.ok(!result.axioms.includes('sorryAx'))
  const missing = await proveTransaction(root, '/missing/lean')
  assert.equal(missing.status, 'inconclusive')
})

test('the same 49 probes execute the Lean transaction and replay cannot change the execution mode', async () => {
  const pin = await subject(root, 'transaction')
  assert.equal(pin.grantRuntime, 'transaction')
  const evidence = await capture(root, pin, 'transaction')
  assert.equal(evidence.observations.length, 49)
  const verdict = await replay(root, evidence, 'transaction')
  assert.equal(verdict.grantTransaction.status, 'proved')
  assert.equal(verdict.grantTransaction.source, pin.transactionSource)
  assert.equal(verdict.implementationProof, 'unproved')
  assert.equal(verdict.deployment, 'unobserved')
  assert.equal(verdict.attested, false)
  assert.deepEqual(
    verdict.implementation.map((r) => [r.status, r.checked]),
    [
      ['pass', 8],
      ['pass', 11],
      ['pass', 30],
    ]
  )
  await assert.rejects(replay(root, evidence), /subject/)
  await assert.rejects(capture(root, await subject(root), 'transaction'), /subject/)
  await assert.rejects(subject(root, 'other'), /runtime/)
})

test('Lean refutes a changed receipt even when the table and SQL are correct', async () => {
  const theorem = await transactionChallenge(root)
  const [definitions, proof] = theorem.split('\ntheorem deliveredExactly')
  assert.ok(proof)
  const wrong = definitions.replace(
    '.reply (receipt action tenant payment)',
    '.reply (receipt (if action = "reuse" then "insert" else action) tenant payment)'
  )
  assert.notEqual(wrong, definitions)
  const input =
    wrong + '\n' + readFileSync(new URL('RetryCounterexample.lean', import.meta.url), 'utf8')
  const checked = await checkLean(input, 'counterexample', [
    'propext',
    'Classical.choice',
    'Quot.sound',
  ])
  assert.equal(checked.status, 'proved', JSON.stringify(checked))
})

test('a different bridge or Lean file cannot claim this transaction', async (t) => {
  const changed = mkdtempSync(join(tmpdir(), 'apiqa-host-review-'))
  t.after(() => rmSync(changed, { recursive: true, force: true }))
  for (const path of ['packages', 'node_modules', 'pnpm-lock.yaml'])
    symlinkSync(join(root, path), join(changed, path))
  const folder = 'verification/implicit'
  cpSync(join(root, folder), join(changed, folder), { recursive: true })
  appendFileSync(join(changed, folder, 'run.mjs'), '\n// another execution path\n')
  await assert.rejects(subject(changed, 'transaction'), /Unreviewed transaction host/)
  appendFileSync(join(changed, folder, 'transaction/Program.lean'), '\n-- different program\n')
  await assert.rejects(transactionChallenge(changed), /Unreviewed transaction source/)
})

test('the command can export the entire transaction proof without running the program', () => {
  const result = spawnSync(
    process.execPath,
    ['examples/implicit/check.mjs', '--transaction', '--challenge'],
    {
      env: { ...process.env, PRIMITIVES: root },
      encoding: 'utf8',
      timeout: 5000,
    }
  )
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /theorem verifiedTransaction : TransactionRefines/)
  assert.match(result.stdout, /#print axioms verifiedTransaction/)
})

test('requesting an unavailable transaction runtime is inconclusive before any observation', () => {
  const proc = spawnSync(
    process.execPath,
    ['examples/implicit/check.mjs', '--transaction', '--json'],
    {
      env: { ...process.env, PRIMITIVES: root, LEAN: '/does-not-exist/lean' },
      encoding: 'utf8',
      timeout: 15000,
    }
  )
  assert.equal(proc.status, 2, proc.stderr)
  const result = JSON.parse(proc.stdout)
  assert.equal(result.status, 'inconclusive')
  assert.match(result.reason, /Lean 4.24.0/)
  assert.equal(result.observations, undefined)
})
