import { readFileSync } from 'node:fs'
import { canonicalJson, sha256Hex } from '../../dist/src/digest.js'
import { checkLean } from '../implicit/proof.mjs'
import { buildChallenge } from './proof.mjs'

// Authority, prior settlement, eligibility for new spend. The reference is
// independently implemented in Lean. Only these finite labels enter source.
const decisions = ['deny', 'charge', 'recover']
const cells = ['000', '001', '010', '011', '100', '101', '110', '111']
const reference = ['deny', 'deny', 'deny', 'deny', 'deny', 'charge', 'recover', 'recover']
const args = (cell) => Array.from(cell, (bit) => (bit === '1' ? 'true' : 'false'))

export async function recoveryChallenge(ctx, table) {
  if (
    !table ||
    Object.keys(table).sort().join(',') !== cells.join(',') ||
    cells.some((k) => !decisions.includes(table[k]))
  )
    throw Error('Unsupported settlement policy')
  const { input: base, counterexample: unsafe } = await buildChallenge(
    ctx.root,
    ctx.program,
    ctx.subject.binding
  )
  if (unsafe) throw Error('A proved purchase key is required')
  const model = readFileSync(new URL('Settlement.lean', import.meta.url), 'utf8')
  const rows = cells.map((k) => '  | ' + args(k).join(', ') + ' => .' + table[k])
  const n = cells.findIndex((k, i) => table[k] !== reference[i])
  const cell = cells[n]
  const counterexample = n < 0 ? undefined : { cell, actual: table[cell], expected: reference[n] }
  const theorem = n < 0 ? 'verifiedRecovery' : 'refutedRecovery'
  const witness =
    n < 0
      ? `theorem verifiedRecovery : Settlement.Guarantee runtimePolicy := by
  apply Settlement.certify
  funext active paid eligible
  cases active <;> cases paid <;> cases eligible <;> rfl`
      : `theorem refutedRecovery :
    ¬ Settlement.Guarantee runtimePolicy ∧
    runtimePolicy ${args(cell).join(' ')} = .${table[cell]} ∧
    Settlement.required ${args(cell).join(' ')} = .${reference[n]} := by
  refine ⟨?_, rfl, rfl⟩
  intro h
  have bad := congrFun (congrFun (congrFun h.1 ${args(cell)[0]}) ${args(cell)[1]}) ${args(cell)[2]}
  cases bad`
  const input = [
    base.replace(/^#print axioms .+$/gm, ''),
    model,
    'def runtimePolicy : Settlement.Table',
    ...rows,
    witness,
    '#print axioms ' + theorem,
    '',
  ].join('\n')
  return { input, theorem, counterexample }
}

export async function proveRecovery(ctx, table, lean) {
  const { input, theorem, counterexample } = await recoveryChallenge(ctx, table)
  const proof = await checkLean(input, theorem, ['propext', 'Classical.choice', 'Quot.sound'], lean)
  const result = { ...proof, policy: await sha256Hex(canonicalJson(table)) }
  if (counterexample && proof.status === 'proved')
    return { ...result, status: 'refuted', counterexample }
  return result
}
