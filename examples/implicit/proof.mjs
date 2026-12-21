import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { sha256Hex } from '../../dist/src/digest.js'

const cells = ['000', '001', '010', '011', '100', '101', '110', '111']

// For the abstract model the checker contributes the entire Lean program.
// The candidate contributes eight enum values. The separate transaction
// check also includes the reviewed executable source pinned in transaction.mjs.
export function decisions(table) {
  if (!table || Object.keys(table).sort().join(',') !== cells.join(','))
    throw Error('Expected exactly eight grant decisions')
  return cells.map((key) => {
    const value = table[key]
    if (!['deny', 'insert', 'reuse'].includes(value)) throw Error('Invalid grant decision')
    return [key, value]
  })
}
function decisionProgram(table) {
  const rows = decisions(table).map(([key, value]) => {
    const bits = [...key].map((bit) => (bit === '1' ? 'true' : 'false')).join(', ')
    return '  | ' + bits + ' => .' + value
  })
  return [
    readFileSync(new URL('Grant.lean', import.meta.url), 'utf8'),
    'def candidate : Table',
    ...rows,
    '',
  ].join('\n')
}

function counterexample(table) {
  for (const key of cells) {
    const [authorized, settled, seen] = [...key].map((bit) => bit === '1')
    const expected = authorized && settled ? (seen ? 'reuse' : 'insert') : 'deny'
    if (table[key] !== expected) return { authorized, settled, seen, expected, actual: table[key] }
  }
}

export function challenge(table) {
  const code = decisionProgram(table)
  const witness = counterexample(table)
  if (witness) {
    const { authorized, settled, seen } = witness
    return [
      code,
      'theorem refutedGrant : ¬ Guarantee candidate := by',
      '  intro h',
      '  have hcell := congrFun (congrFun (congrFun h.decisions ' +
        authorized +
        ') ' +
        settled +
        ') ' +
        seen,
      '  cases hcell',
      '#print axioms refutedGrant',
      '',
    ].join('\n')
  }
  return [
    code,
    'theorem verifiedGrant : Guarantee candidate := refines candidate (by',
    '  funext a b c',
    '  cases a <;> cases b <;> cases c <;> rfl)',
    '#print axioms verifiedGrant',
    '',
  ].join('\n')
}

export function leanVersion(lean = process.env.LEAN ?? 'lean') {
  const version = spawnSync(lean, ['--version'], { encoding: 'utf8', timeout: 10000 })
  return version.status === 0 && version.stdout.startsWith('Lean (version 4.24.0,')
    ? version.stdout.trim()
    : null
}

export async function checkLean(input, theorem, axioms, lean = process.env.LEAN ?? 'lean') {
  const base = { theorem, challenge: await sha256Hex(input) }
  const opts = { encoding: 'utf8', timeout: 20000 }
  const version = leanVersion(lean)
  if (!version) return { ...base, status: 'inconclusive', reason: 'Lean 4.24.0 required' }
  const run = spawnSync(lean, ['--stdin', '-DwarningAsError=true'], { ...opts, input })
  const expected =
    "'" +
    theorem +
    "' " +
    (axioms.length
      ? 'depends on axioms: [' + axioms.join(', ') + ']'
      : 'does not depend on any axioms')
  if (run.status !== 0 || run.stdout.trim() !== expected)
    return {
      ...base,
      status: 'inconclusive',
      reason: run.error?.message ?? (run.stderr || run.stdout || 'No checked proof'),
    }
  return { ...base, status: 'proved', checker: version, axioms }
}

export async function proveGrant(table, lean) {
  const input = challenge(table)
  const witness = counterexample(table)
  const checked = await checkLean(
    input,
    witness ? 'refutedGrant' : 'verifiedGrant',
    witness ? [] : ['propext', 'Quot.sound'],
    lean
  )
  if (witness && checked.status === 'proved')
    return { ...checked, status: 'refuted', counterexample: witness }
  return checked
}
