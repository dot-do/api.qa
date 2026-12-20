// Standalone DISC-04 witness. Its key is created before the candidate starts.
// The operator pins the public key directly from this private process pipe.
import { generateKeyPairSync, sign, verify } from 'node:crypto'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { canonicalJson } from '../src/digest.ts'
import { loopback, observe } from './disc-04.mjs'

const phases = [
  ['unenrolled', 'person'],
  ['original', 'person', 'teams'],
  ['wrong-audience', 'wrong-audience'],
  ['wrong-workspace', 'wrong-workspace'],
  ['before-handoff', 'agent'],
  ['short-session', 'short', 'teams'],
  ['expired', 'short'],
  ['recovered', 'person', 'teams'],
  ['session-revoked', 'person'],
  ['new-session', 'returning', 'teams'],
  ['handed-off', 'returning'],
  ['agent', 'agent', 'teams'],
  ['other-person', 'other-person'],
  ['other-actor', 'other-actor'],
  ['binding-moved', 'agent'],
  ['new-grant', 'agent', 'regions'],
  ['grant-revoked', 'agent'],
]
const probes = [
  ['/teams/west/', 'S7'], ['/teams/east/', 'S7'], ['/teams/west/', 'missing'],
  ['/teams/west/', 'S8'], ['/regions/west/', 'S7'], ['/regions/west/', 'S8'],
]

function report(origin, challenge) {
  if (!loopback(origin) || typeof challenge !== 'string' || !/^[a-f0-9]{64}$/.test(challenge)) throw Error('Invalid target')
  return {
    profile: 'DISC-04/loopback@1', origin, challenge,
    releases: ['west@1/R1/E1', 'west@2/R2/E1'],
    phases: phases.map(([name]) => name), observations: phases.length * probes.length * 2,
  }
}

export function verifyReceipt(receipt, { origin, challenge, publicKey }) {
  try {
    const expected = report(origin, challenge)
    const bytes = Buffer.from(receipt.signature, 'base64url')
    return publicKey.kty === 'OKP' && publicKey.crv === 'Ed25519' && bytes.toString('base64url') === receipt.signature &&
      isDeepStrictEqual(receipt.report, expected) &&
      verify(null, Buffer.from(canonicalJson(expected)), { key: publicKey, format: 'jwk' }, bytes)
  } catch { return false }
}

async function run() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const send = message => process.stdout.write(JSON.stringify(message) + '\n')
  send(publicKey.export({ format: 'jwk' }))
  const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
  async function next() {
    const line = await lines.next()
    if (line.done) throw Error('Incomplete observations')
    return JSON.parse(line.value)
  }
  const { origin, challenge } = await next()
  const body = report(origin, challenge)
  const sessions = new Map()
  for (const [phase, account, visible] of phases) {
    const token = await next()
    if (typeof token !== 'string' || !token) throw Error('Missing session')
    if (!sessions.has(account)) {
      if ([...sessions.values()].includes(token)) throw Error('Expected distinct sessions')
      sessions.set(account, token)
    }
    if (sessions.get(account) !== token) throw Error('Session changed')
    for (const [root, id] of probes) {
      const allowed = id === 'S7' && root === '/' + visible + '/west/'
      for (const rpc of [false, true]) await observe(origin, token, root, id, rpc, allowed)
    }
    send(phase)
  }
  if (!(await lines.next()).done) throw Error('Unexpected input')
  const signature = sign(null, Buffer.from(canonicalJson(body)), privateKey).toString('base64url')
  send({ report: body, signature })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { await run() }
  catch {
    process.stdin.destroy()
    process.stderr.write('DISC-04 witness failed\n')
    process.exitCode = 1
  }
}
