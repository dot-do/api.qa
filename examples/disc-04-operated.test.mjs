// Run as the operator. Neither child can select an identity, verifier key,
// challenge or profile on behalf of the other.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loopback } from './disc-04.mjs'
import { verifyReceipt } from './disc-04-operated.mjs'

const witness = fileURLToPath(new URL('./disc-04-operated.mjs', import.meta.url))
const { ID_ACCESS_TOKEN_SDK, DISCOVERY_HOST, DOTDO_RUNTIME } = process.env

function service(t, script, env = {}, stderr = 'inherit') {
  const child = spawn(process.execPath, [script], { env, stdio: ['pipe', 'pipe', stderr], timeout: 30000 })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  t.after(() => { if (child.exitCode === null) child.stdin.end() })
  const send = value => child.stdin.write(JSON.stringify(value) + '\n')
  const next = async () => {
    const line = await lines.next()
    assert.equal(line.done, false, 'Service closed without a reply')
    return JSON.parse(line.value)
  }
  return { next, send, closed, end: () => child.stdin.end(), async call(value) { send(value); return next() } }
}

async function issuer() {
  // A read-only extract of id.org.ai f8ef915 src/sdk/oauth/access-token-jwt.ts.
  const hash = createHash('sha256').update(await readFile(ID_ACCESS_TOKEN_SDK)).digest('hex')
  assert.equal(hash, 'd6dc6e40242be18fe1fd86809131e28f639a76c0b68dd78682711232c9216d8e')
  const { signAccessTokenJwt } = await import(pathToFileURL(ID_ACCESS_TOKEN_SDK))
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256',
    modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, false, ['sign', 'verify'])
  const kid = randomUUID()
  const key = { ...await crypto.subtle.exportKey('jwk', keys.publicKey), kid }
  function issue(claims = {}, seconds = 90) {
    const iat = Math.floor(Date.now() / 1000)
    return signAccessTokenJwt({ ...keys, kid, alg: 'RS256', createdAt: Date.now() }, {
      iss: 'https://identity.test', sub: 'person', client_id: 'qa', org_id: 'shop',
      aud: 'https://discovery.test', scope: 'saved:read', iat, exp: iat + seconds, jti: randomUUID(), ...claims,
    })
  }
  return { key, issue }
}

test('a partial sequence cannot produce a signed receipt', async t => {
  const reader = service(t, witness, {}, 'ignore')
  assert.equal((await reader.next()).crv, 'Ed25519')
  reader.send({ origin: 'http://127.0.0.1:19000', challenge: randomBytes(32).toString('hex') })
  reader.end()
  assert.deepEqual(await reader.closed, [1, null])
  await assert.rejects(reader.next(), /closed without a reply/)
})

test('operator controls issuer, movement and handoff while a separate witness verifies every response', {
  skip: !DISCOVERY_HOST && !ID_ACCESS_TOKEN_SDK && 'Set DISCOVERY_HOST, DOTDO_RUNTIME and ID_ACCESS_TOKEN_SDK',
}, async t => {
  assert.ok(DISCOVERY_HOST && DOTDO_RUNTIME && ID_ACCESS_TOKEN_SDK)
  const { key, issue } = await issuer()
  const challenge = randomBytes(32).toString('hex')
  const reader = service(t, witness)
  const publicKey = await reader.next()
  assert.equal(publicKey.crv, 'Ed25519')
  const host = service(t, DISCOVERY_HOST, { DOTDO_RUNTIME })
  const origin = await host.call({ action: 'open', key })
  assert.ok(loopback(origin))
  reader.send({ challenge, origin })
  async function check(phase, token) {
    assert.equal(await reader.call(token), phase)
  }
  async function control(action, token, expected = true) {
    assert.equal(await host.call({ action, token }), expected, action)
  }
  const person = await issue()
  const actor = { act: { sub: 'assistant' } }
  const agent = await issue(actor)
  await check('unenrolled', person)
  await control('grant', person)
  await check('original', person)
  for (const [phase, claims] of [
    ['wrong-audience', { aud: 'https://another.test' }], ['wrong-workspace', { org_id: 'another' }],
  ]) {
    const token = await issue(claims)
    await control('admit', token, false)
    await check(phase, token)
  }
  await control('admit', agent)
  await check('before-handoff', agent)
  const deadline = Math.floor(Date.now() / 1000) + 3
  const short = await issue({ exp: deadline })
  await control('admit', short)
  await check('short-session', short)
  await wait(Math.max(0, deadline * 1000 - Date.now() + 30))
  await check('expired', short)
  await control('recover')
  await check('recovered', person)
  await control('withdraw', person)
  await control('admit', person, false)
  await check('session-revoked', person)
  const returning = await issue()
  await control('admit', returning)
  await check('new-session', returning)
  const otherPerson = await issue({ ...actor, sub: 'other' })
  const otherActor = await issue({ act: { sub: 'other' } })
  await control('admit', otherPerson)
  await control('admit', otherActor)
  await control('handoff', otherPerson, false)
  await control('handoff', otherActor, false)
  await control('handoff', agent)
  await check('handed-off', returning)
  await check('agent', agent)
  await check('other-person', otherPerson)
  await check('other-actor', otherActor)
  await control('move')
  await check('binding-moved', agent)
  await control('regrant', agent)
  await check('new-grant', agent)
  await control('revoke-grant')
  await check('grant-revoked', agent)
  host.end()
  reader.end()
  const receipt = await reader.next()
  assert.deepEqual(await host.closed, [0, null])
  assert.deepEqual(await reader.closed, [0, null])
  const pin = { challenge, publicKey, origin }
  assert.ok(verifyReceipt(receipt, pin))
  assert.equal(receipt.report.observations, 204)
  assert.equal(receipt.report.phases.length, 17)
  const other = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' })
  for (const mismatch of [{ origin: 'http://127.0.0.1:1' }, { challenge: randomBytes(32).toString('hex') },
    { publicKey: other }]) assert.equal(verifyReceipt(receipt, { ...pin, ...mismatch }), false)
  const changed = structuredClone(receipt)
  changed.report.releases[0] = 'west@1/R1/E2'
  assert.equal(verifyReceipt(changed, pin), false)
  assert.equal(verifyReceipt({ ...receipt, signature: 'changed' }, pin), false)
  t.diagnostic('204 direct and RPC observations across 17 phases. Local signed receipt verified against a pinned key and fresh challenge.')
})
