// Lean gets the eight decisions consumed by Builder. No publisher data or
// candidate-supplied program text enters the proof.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { checkLean } from '../implicit/proof.mjs'

export async function proveSelection(bytes) {
  const table = JSON.parse(bytes)
  const labels = ['commit', 'stale', 'replay', 'conflict']
  const cells = Array.from({ length: 8 }, (_, i) => i.toString(2).padStart(3, '0'))
  if (!table || Object.keys(table).sort().join(',') !== cells.join(','))
    throw Error('Expected all eight selection decisions')
  const rows = cells.map((key) => {
    const label = table[key]
    if (!labels.includes(label)) throw Error('Invalid selection decision')
    const bits = [...key].map((bit) => (bit === '1' ? 'true' : 'false'))
    return '  | ' + bits.join(', ') + ' => .' + label
  })
  const input = [
    readFileSync(new URL('Selection.lean', import.meta.url), 'utf8'),
    'def candidate : Selection.Table',
    ...rows,
    'theorem verifiedSelection : Selection.Guarantee candidate := Selection.certify candidate (by',
    '  funext seen same current',
    '  cases seen <;> cases same <;> cases current <;> rfl)',
    '#print axioms verifiedSelection',
    '',
  ].join('\n')
  return checkLean(input, 'verifiedSelection', ['propext', 'Quot.sound'])
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sb = resolve(process.env.SB ?? '../sb')
  const result = await proveSelection(
    readFileSync(join(sb, 'spec/examples/first-five/sources/selection.json'), 'utf8')
  )
  console.log(JSON.stringify(result))
  if (result.status !== 'proved') process.exitCode = 1
}
