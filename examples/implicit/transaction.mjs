import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha256Hex } from '../../dist/src/digest.js'
import { grantTable } from './definitions.mjs'
import { checkLean, decisions } from './proof.mjs'

// Never elaborate arbitrary source supplied by a candidate. Changing this pin
// requires review of the program and I/O driver before the proof is run again.
export const reviewedSource = 'bd6afd9a9b47c809de9e071c8ecf588183174f6d76a6cd2f25e35d4a72505b84'

const reviewedHost = {
  'grant.mjs': 'c14b2a53a98b7f140ead31deffe378aa8f602e9a1fcf9b2d0999e0cf8e3d26b3',
  'run.mjs': '16987d949c60177a659afb302b1e0eafcc57ae55b80055e71c1bd31efc35a06d',
  'transaction/host.mjs': '4f318f5e95bbd80f1775fefa8f02f0fd64a36eccaf5438055ed828a2f0d8d146',
}

// Bind the launcher too. A change here could silently redirect the selected
// runtime to the older Node path, even if the Lean theorem still holds.
export async function checkTransactionHost(root) {
  for (const [path, digest] of Object.entries(reviewedHost)) {
    const source = readFileSync(join(root, 'verification/implicit', path), 'utf8')
    if ((await sha256Hex(source)) !== digest) throw Error('Unreviewed transaction host: ' + path)
  }
  await transactionChallenge(root)
}

export async function transactionChallenge(root) {
  const source = readFileSync(join(root, 'verification/implicit/transaction/Program.lean'), 'utf8')
  if ((await sha256Hex(source)) !== reviewedSource) throw Error('Unreviewed transaction source')
  const entries = decisions(grantTable(root)).map(
    ([key, value]) => '("' + key + '", .str "' + value + '")'
  )
  return [
    source,
    readFileSync(new URL('Grant.lean', import.meta.url), 'utf8'),
    'def runtimeTable : Lean.Json := Lean.Json.mkObj [' + entries.join(', ') + ']',
    readFileSync(new URL('Transaction.lean', import.meta.url), 'utf8'),
    '#print axioms verifiedTransaction',
    '',
  ].join('\n')
}

export async function proveTransaction(root, lean) {
  const input = await transactionChallenge(root)
  const checked = await checkLean(
    input,
    'verifiedTransaction',
    ['propext', 'Classical.choice', 'Quot.sound'],
    lean
  )
  return {
    ...checked,
    source: reviewedSource,
    scope: 'GrantProgram.grant under executeSQL',
    assumptions: [
      'Well-formed JSON requests supply trusted authority and settlement facts.',
      'The ledger starts with at most one grant per tenant and payment for the uniqueness claim.',
      'SQL effects follow the serial model with rollback before commit and durability after commit.',
      'Lean execution, JSON transport and host I/O faithfully execute the command program.',
    ],
  }
}
