// Loopback is the control path to Wrangler's --remote preview. No data API,
// input records, arbitrary target URL, local emulator or publisher access.
const revision = process.argv[2]
if (!/^[a-f0-9]{64}$/.test(revision) || process.argv.length !== 3)
  throw Error('Pass the exact revision emitted by prepare.mjs')

const sources = ['gleif', 'usgs', 'crossref', 'npm', 'pypi']
const phases = [
  'capture',
  'provenance',
  'publisher',
  'pages',
  'lookups',
  'decisions',
  'restart',
  'replay',
  'conflict',
  'replace',
  'stale',
  'race',
  'clear',
  'history',
  'complete',
]
const statuses = { pass: 200, fail: 422, inconclusive: 503 }
const fields = [
  'name',
  'status',
  'revision',
  'phase',
  'count',
  'confirmed',
  'checks',
  'direct',
  'resets',
  'races',
]
const bounded = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max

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

async function verify(name) {
  const uncertain = (phase) => ({ name, status: 'inconclusive', phase })
  try {
    const response = await fetch('http://127.0.0.1:14882/check/' + name, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(65000),
    })
    const result = await aggregate(response)
    if (
      !result ||
      result.name !== name ||
      Object.keys(result).length !== fields.length ||
      !fields.every((key) => Object.hasOwn(result, key))
    )
      return uncertain('control')
    if (result.revision !== revision) return uncertain('revision')
    const { status, phase, checks, count, confirmed, direct, resets, races } = result
    if (
      typeof status !== 'string' ||
      !Object.hasOwn(statuses, status) ||
      statuses[status] !== response.status ||
      !phases.includes(phase) ||
      !bounded(checks, 900) ||
      !bounded(count, 500) ||
      !bounded(confirmed, count) ||
      !bounded(direct, 2) ||
      !bounded(resets, 1) ||
      !bounded(races, 1)
    )
      return uncertain('control')
    if (
      status === 'pass' &&
      (phase !== 'complete' ||
        count < 2 ||
        confirmed !== count ||
        checks !== 65 + 3 * Math.ceil(count / 2) ||
        direct !== 2 ||
        resets !== 1 ||
        races !== 1)
    )
      return uncertain('coverage')
    return { name, status, phase, count, confirmed, checks, direct, resets, races }
  } catch {
    return uncertain('control')
  }
}

const runs = []
for (const name of sources) runs.push(await verify(name))
const passed = runs.filter((row) => row.status === 'pass').length
const status = runs.some((row) => row.status === 'fail')
  ? 'fail'
  : passed === sources.length
    ? 'pass'
    : 'inconclusive'
console.log(JSON.stringify({ status, revision, passed, attempted: sources.length, runs }))
if (status !== 'pass') process.exitCode = 1
