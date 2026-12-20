// Standalone, loopback-only verifier. No imports from the candidate or its SDK.
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline'

const phases = [
  ['original', 'person', 'teams'],
  ['recovered', 'person', 'teams'],
  ['session-revoked', 'person'],
  ['new-session', 'returning', 'teams'],
  ['handed-off', 'returning'],
  ['agent', 'agent', 'teams'],
  ['binding-moved', 'agent'],
  ['new-grant', 'agent', 'regions'],
  ['grant-revoked', 'agent'],
]

export async function observe(origin, token, root, id, rpc, allowed) {
  if (!loopback(origin)) throw Error('Invalid listener')
  const direct = origin + root + 'saved/' + id
  const response = await fetch(rpc ? origin + root + 'rpc' : direct, {
    method: rpc ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: rpc ? JSON.stringify({ method: 'SavedAddress.get', id, args: [] }) : undefined,
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(3000),
  })
  const current = root === '/regions/west/'
  const expected = allowed ? {
    $id: 'S7', $type: 'SavedAddress', url: direct, note: 'side door',
    source: 'addresses/v1', edition: 'E1', record: 7, street: '45 North Road',
  } : { code: 'NOT_FOUND', error: 'Missing' }
  const binding = ['namespace', 'revision', 'release'].map(key => response.headers.get('x-platform-' + key))
  const expectedBinding = allowed
    ? ['shop.example/teams/west', current ? 'west@2' : 'west@1', current ? 'R2' : 'R1'].map(encodeURIComponent)
    : [null, null, null]
  if (response.status !== (allowed ? 200 : 404) || response.headers.get('cache-control') !== 'private, no-store' ||
      !isDeepStrictEqual(binding, expectedBinding) || !isDeepStrictEqual(await response.json(), expected)) {
    throw Error('Unexpected private read')
  }
}

export function loopback(origin) {
  return typeof origin === 'string' && /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin) &&
    new URL(origin).origin === origin
}

// The operator supplies only a listener and the current scoped session.
// Keep phase order, credential continuity and expected observations here.
export async function verify(inputs, acknowledge) {
  let origin
  const tokens = new Map()
  let index = 0
  for await (const input of inputs) {
    const [phase, identity, visible] = phases[index] ?? []
    if (!phase || !loopback(input?.origin) || typeof input.token !== 'string' || !input.token ||
        Object.keys(input).length !== 2) throw Error('Invalid observation input')
    origin ??= input.origin
    if (origin !== input.origin) throw Error('Listener changed')
    if (!tokens.has(identity)) {
      if ([...tokens.values()].includes(input.token)) throw Error('Missing replacement session')
      tokens.set(identity, input.token)
    }
    if (tokens.get(identity) !== input.token) throw Error('Session changed within a phase')
    try {
      for (const [root, id] of [
        ['/teams/west/', 'S7'], ['/teams/east/', 'S7'], ['/teams/west/', 'missing'], ['/regions/west/', 'S7'],
      ]) {
        const allowed = id === 'S7' && root === '/' + visible + '/west/'
        for (const rpc of [false, true]) await observe(origin, input.token, root, id, rpc, allowed)
      }
    } catch {
      // Never print private responses, credentials or caller-supplied URLs.
      throw Error('DISC-04 check failed during ' + phase)
    }
    index++
    acknowledge({ phase, observations: 8 })
  }
  if (index !== phases.length) throw Error('Incomplete DISC-04 sequence')
  return { phases: index, observations: index * 8, attested: false }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const lines = createInterface({ input: process.stdin })
  async function* sessions() {
    for await (const line of lines) yield JSON.parse(line)
  }
  const send = result => process.stdout.write(JSON.stringify(result) + '\n')
  try { send(await verify(sessions(), send)) }
  catch { lines.close(); process.stderr.write('DISC-04 verification failed\n'); process.exitCode = 1 }
}
