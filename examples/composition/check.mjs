// Source-only negative controls. The only substitutions are compiler output
// and declarative obligations. No hosted application or dataset runs here.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkContract, requireProof } from './policy.mjs'
import { compile, checkProgram } from './certify.mjs'
import { assemble, inspect, stage, testName } from './prepare.mjs'
import { proveSelection } from '../sources/proof.mjs'

const owner = process.argv[2]
if (!testName.test(owner)) throw Error('Pass the dedicated private v1 Test name')
const npm = compile('npm')
const gleif = compile('gleif')
assert.throws(() => checkContract('npm', gleif.artifact), /missing or weakened/)
const missing = structuredClone(npm.artifact)
delete missing.contract.obligations['Record.select']['Record.select.originalReceipt']
assert.throws(() => checkContract('npm', missing), /missing or weakened/)
const removed = structuredClone(npm.artifact)
removed.plan.cases.pop()
assert.throws(() => checkContract('npm', removed), /missing Digital Specs case/)
const dropped = structuredClone(npm.artifact)
dropped.plan.cases[0].steps.pop()
assert.throws(() => checkContract('npm', dropped), /incomplete Digital Specs coverage/)
const weakened = structuredClone(npm.artifact)
weakened.assertions['Record.select.oneCommit@1'].inputs.value = 'string'
assert.throws(() => checkContract('npm', weakened), /incorrect assertion types/)

const model = await proveSelection(npm.decisions)
assert.equal(model.status, 'proved')
assert.equal(requireProof(model).build, 'blocked')
const checked = await checkProgram(npm.tag, npm.bytes)
assert.equal(checked.status, 'proved')
assert.equal(requireProof(model, gleif.bytes, checked).build, 'blocked')
assert.equal((await checkProgram(gleif.tag, npm.bytes)).status, 'inconclusive')
for (const [at, wrong] of [
  [2, 17],
  [9, 0],
  [17, 1],
  [19, 1],
]) {
  const program = npm.bytes.slice()
  program[at] = wrong
  assert.equal((await checkProgram(npm.tag, program)).status, 'inconclusive')
}
const start = performance.now()
const a = await assemble('npm', owner)
const elapsedA = Math.round(performance.now() - start)
const clock = performance.now()
const b = await assemble('gleif', owner)
const elapsedB = Math.round(performance.now() - clock)
for (const key of ['policy', 'config', 'proofs', 'executor', 'plan', 'compiler'])
  assert.equal(a.manifest[key], b.manifest[key])
for (const key of ['program', 'contract', 'build', 'challenge'])
  assert.notEqual(a.manifest[key], b.manifest[key])

const dir = stage(a)
const path = join(dir, 'owner/composition/select.bin')
try {
  writeFileSync(path, gleif.bytes)
  assert.throws(() => inspect(dir, a), /program substitution/)
} finally {
  writeFileSync(path, npm.bytes)
}
inspect(dir, a)
console.log(
  JSON.stringify({
    status: 'pass',
    claims: 'required',
    substitution: 'blocked',
    sameExecutor: true,
    checked: [a.manifest.build, b.manifest.build],
    ms: [elapsedA, elapsedB],
  })
)
