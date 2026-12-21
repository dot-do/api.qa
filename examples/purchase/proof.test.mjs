import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { proveBinding, keySource, buildChallenge } from './proof.mjs'

const root = resolve(process.env.PRIMITIVES ?? '../primitives.org.ai')
const sb = resolve(process.env.SB ?? '../sb')
const program = readFileSync(join(sb, 'spec/examples/first-five/purchase/Key.lean'), 'utf8')

test('the shared binding is checked against the actual grant and one unchanged composition theorem', async () => {
  const result = await proveBinding(root, program, 'order')
  assert.equal(result.status, 'proved', JSON.stringify(result))
  assert.equal(result.keySource, keySource)
  assert.ok(!result.axioms.includes('sorryAx'))
  const absent = await proveBinding(root, program, 'order', '/does-not-exist/lean')
  assert.equal(absent.status, 'inconclusive')
})

test('each of the three incorrect proposals has a checked negation and a buyer example', async () => {
  for (const binding of ['attempt', 'tenant', 'local']) {
    const result = await proveBinding(root, program, binding)
    assert.equal(result.status, 'refuted', JSON.stringify(result))
    assert.ok(result.counterexample)
    assert.notEqual(result.counterexample.expected, result.counterexample.actual)
  }
})

test('only the reviewed source and finite choices can enter Lean', async () => {
  await assert.rejects(buildChallenge(root, program + '\n', 'order'), /source/)
  for (const bad of ['no', 'constructor', 'order"\n#eval "ignored"', ['order']])
    await assert.rejects(buildChallenge(root, program, bad), /binding/)
})
