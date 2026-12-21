import { readFileSync } from 'node:fs'
import { sha256Hex } from '../../dist/src/digest.js'
import { transactionChallenge } from '../implicit/transaction.mjs'
import { checkLean } from '../implicit/proof.mjs'

export const keySource = '3b78837a6f31de0b4aa966bcf11516b04fc61e491a83b6afc6eb314d2444f95d'
const transaction = '62327d5e6a745f6bd151cfc022d562b5c6ac09b1e85a72da6290b4f71d7103a7'
const composition = 'f785e10f8db527a14568e9737a20e86055cb3f082402e3bee429a3b25dc6e5d9'

// Only these verifier-owned identifiers and witnesses can be emitted into a challenge.
const rules = new Map([
  ['order', ['byOrder', 'acceptsOrder']],
  [
    'attempt',
    ['byAttempt', 'rejectsAttempt', 'first', 'O1', 'A new attempt duplicates the grant.'],
  ],
  [
    'tenant',
    ['byTenant', 'rejectsTenant', 'first', 'O2', 'The second order would reuse the first grant.'],
  ],
  [
    'local',
    [
      'byLocalId',
      'rejectsLocalId',
      'second',
      'O1',
      'Two issuers both used O1. The second purchase would lose its grant.',
    ],
  ],
])

const withoutReports = (source) => source.replace(/^#print axioms .+$/gm, '')

export async function buildChallenge(root, program, binding) {
  if ((await sha256Hex(program)) !== keySource) throw Error('Unreviewed purchase key source')
  if (!rules.has(binding)) throw Error('Unsupported purchase binding')
  const tx = await transactionChallenge(root)
  const rule = readFileSync(new URL('../order-retry/OrderRetry.lean', import.meta.url), 'utf8')
  if ((await sha256Hex(tx)) !== transaction || (await sha256Hex(rule)) !== composition)
    throw Error('Review the changed grant or order proof')

  const [model, lemma, issuer, order, reason] = rules.get(binding)
  const expected = binding === 'attempt' ? 'reuse' : 'insert'
  const actual = expected === 'insert' ? 'reuse' : 'insert'
  const theorem = reason ? 'refutedBinding' : 'verifiedBinding'
  const counterexample = reason && {
    reason,
    expected,
    actual,
    first: ['T', 'A', 'O1', 'P1'],
    second: ['T', issuer === 'first' ? 'A' : 'B', order, 'P2'],
  }
  const claim = reason
    ? `
def original : Purchase := ⟨"T", .first, "O1"⟩
def later : Purchase := ⟨"T", .${issuer}, "${order}"⟩
theorem refutedBinding :
    ¬ Correct selected ∧
    (if original = later then "reuse" else "insert") = "${expected}" ∧
    observe (selected original "P1") (selected later "P2") = some ("${actual}", 1, 1) := by
  refine ⟨?_, rfl, ?_⟩
  · rw [selectedModel]
    exact ${lemma}
  · rw [observedPair]
    rfl`
    : `
theorem verifiedBinding : Correct selected := by
  rw [selectedModel]
  exact ${lemma}`

  const input = `${withoutReports(tx)}
${withoutReports(rule)}
namespace Checkout
${program}
end Checkout

open OrderRetry
def selected (o : Purchase) (attempt : String) : Key :=
  let tag := match o.issuer with
    | .first => "A"
    | .second => "B"
  Checkout.purchaseKey "${binding}" o.tenant tag o.localId attempt

theorem selectedModel : selected = ${model} := by
  funext o attempt
  obtain ⟨t, issuer, id⟩ := o
  cases issuer <;> rfl
${claim}

#print axioms ${theorem}
`
  return { input, theorem, counterexample }
}

export async function proveBinding(root, program, binding, lean) {
  const { input, theorem, counterexample } = await buildChallenge(root, program, binding)
  const result = await checkLean(
    input,
    theorem,
    ['propext', 'Classical.choice', 'Quot.sound'],
    lean
  )
  const record = { ...result, keySource, transaction, composition, binding }
  if (counterexample && result.status === 'proved')
    return { ...record, status: 'refuted', counterexample }
  return record
}
