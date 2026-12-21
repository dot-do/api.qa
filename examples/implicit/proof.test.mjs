import assert from 'node:assert/strict'
import test from 'node:test'
import { proveGrant } from './proof.mjs'

const choices = {
  '000': 'deny',
  '001': 'deny',
  '010': 'deny',
  '011': 'deny',
  100: 'deny',
  101: 'deny',
  110: 'insert',
  111: 'reuse',
}

test('Lean checks the grant decision for arbitrary sequences, without accepting an observer verdict', async () => {
  const checked = await proveGrant(choices)
  assert.equal(checked.status, 'proved', JSON.stringify(checked))
  assert.equal(checked.theorem, 'verifiedGrant')
  assert.equal(checked.axioms.includes('sorryAx'), false)
  assert.match(checked.challenge, /^[a-f0-9]{64}$/)
})

test('a wrong decision returns a concrete witness, and missing Lean cannot yield a proof', async () => {
  const wrong = await proveGrant({ ...choices, 111: 'insert' })
  assert.equal(wrong.status, 'refuted')
  assert.deepEqual(wrong.counterexample, {
    authorized: true,
    settled: true,
    seen: true,
    expected: 'reuse',
    actual: 'insert',
  })
  const missing = await proveGrant(choices, '/does-not-exist/lean')
  assert.equal(missing.status, 'inconclusive')
  await assert.rejects(
    proveGrant({ ...choices, 111: 'reuse\n#check false' }),
    /Invalid grant decision/
  )
  await assert.rejects(proveGrant({ ...choices, attested: true }), /exactly eight/)
  await assert.rejects(proveGrant({ '000': 'deny' }), /exactly eight/)
})

test('Lean refutes a wrong choice in every position of the actual decision table', async () => {
  for (const [cell, expected] of Object.entries(choices)) {
    const actual = expected === 'deny' ? 'insert' : 'deny'
    const result = await proveGrant({ ...choices, [cell]: actual })
    assert.equal(result.status, 'refuted', cell)
    const { authorized, settled, seen } = result.counterexample
    assert.equal([authorized, settled, seen].map(Number).join(''), cell)
    assert.equal(result.counterexample.expected, expected)
    assert.equal(result.counterexample.actual, actual)
  }
})
