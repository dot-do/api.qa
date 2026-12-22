// Run with the original Builder inputs. A decision theorem alone cannot
// discharge the independently required composition claim.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { proveSelection } from '../sources/proof.mjs'
import { requireProof } from './policy.mjs'
const input = resolve(process.env.SB, 'spec/examples/first-five/sources/selection.json')
const model = await proveSelection(readFileSync(input, 'utf8'))
const report = requireProof(model)
console.log(JSON.stringify(report))
process.exitCode = model.status !== 'proved' ? 1 : report.build === 'blocked' ? 2 : 0
