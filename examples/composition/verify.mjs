// Loopback only controls an authenticated Wrangler --remote session.
// No request, ledger, user identifier or publisher bytes enter this process.
import { isDeepStrictEqual as same } from 'node:util'
import { platform, ready } from './control.mjs'
import profile from './profile.json' with { type: 'json' }

const [name, owner, dir, version, previous, ...extra] = process.argv.slice(2)
if (!version || extra.length)
  throw Error('Pass provider, private Test name, upload directory and deployed version')
const bundle = await ready(name, owner, dir, version)
const { subject } = bundle.manifest
if (previous !== undefined && (!/^[0-9a-f]{64}$/.test(previous) || previous === subject))
  throw Error('Use a different previously observed subject for the rejection control')

const fields = [
  'status',
  'name',
  'phase',
  'subject',
  'version',
  'at',
  'checks',
  'counts',
  'confirmed',
  'details',
  'restarts',
  'races',
  'commits',
  'rejected',
]
const statuses = { pass: 200, inconclusive: 503, fail: 422 }
const bounded = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max
const total = (a) => a.reduce((s, n) => s + n, 0)

async function aggregate(response) {
  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw Error('control')
  }
  const stream = response.body.getReader()
  const bytes = new Uint8Array(1024)
  let size = 0
  try {
    while (true) {
      const { done, value } = await stream.read()
      if (done) break
      if (size + value.byteLength > bytes.byteLength) throw Error('limit')
      bytes.set(value, size)
      size += value.byteLength
    }
  } finally {
    await stream.cancel()
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
}

async function observe() {
  let phase = 'platform'
  const uncertain = () => ({ name, status: 'inconclusive', phase })
  try {
    const before = platform(bundle)
    phase = 'control'
    const start = Date.now()
    const res = await fetch('http://127.0.0.1:14882/observe', {
      method: 'POST',
      redirect: 'error',
      headers: { 'If-Match': '"' + (previous ?? subject) + '"' },
      signal: AbortSignal.timeout(70000),
    })
    const result = previous ? null : await aggregate(res)
    if (previous) await res.body?.cancel()
    phase = 'platform'
    if (!same(before, platform(bundle))) return uncertain()
    if (previous)
      return {
        name,
        status: res.status === 404 ? 'refused' : 'fail',
        phase: 'subject',
        version,
        subject,
      }
    phase = 'control'
    if (!result || !same(Object.keys(result).sort(), fields.slice().sort())) return uncertain()
    const {
      status,
      phase: step,
      checks,
      counts,
      confirmed,
      details,
      restarts,
      races,
      commits,
      rejected,
      at,
    } = result
    if (
      result.name !== name ||
      result.version !== version ||
      result.subject !== subject ||
      typeof status !== 'string' ||
      !Object.hasOwn(statuses, status) ||
      res.status !== statuses[status] ||
      ![...profile.checks, 'complete'].includes(step) ||
      !Array.isArray(counts) ||
      counts.length !== profile.checks.length ||
      counts.some((n) => !bounded(n, 50)) ||
      checks !== total(counts) ||
      !bounded(confirmed, 5) ||
      !bounded(details, 2) ||
      !bounded(restarts, 1) ||
      !bounded(races, 1) ||
      !bounded(commits, 4) ||
      !bounded(rejected, 3) ||
      !bounded(at, Date.now() + 60000)
    )
      return uncertain()
    if (status !== 'pass') return { name, status, phase: step, checks, counts, confirmed, details }
    phase = 'coverage'
    if (
      step !== 'complete' ||
      !same(counts, profile.checksByPhase) ||
      confirmed !== profile.providers[name].records ||
      details !== 2 ||
      restarts !== 1 ||
      races !== 1 ||
      commits !== 4 ||
      rejected !== 3 ||
      at < start - 60000 ||
      at < Date.parse(before.deployed) ||
      at + profile.expiresAfterMs <= Date.now()
    )
      return uncertain()
    return { ...result, ...before, expires: at + profile.expiresAfterMs }
  } catch {
    return uncertain()
  }
}
const result = await observe()
console.log(JSON.stringify(result))
if (result.status !== (previous ? 'refused' : 'pass')) process.exitCode = 1
