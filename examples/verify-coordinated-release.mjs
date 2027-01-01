// Local, unsigned fixture. Run with Node 22.13+ from api.qa:
// node examples/verify-coordinated-release.mjs ../platform
// node examples/verify-coordinated-release.mjs ../platform examples/publication-workerd/cli.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const cwd = resolve(process.argv[2] ?? '../platform')
const cli = resolve(cwd, process.argv[3] ?? 'examples/coordinated-release.mjs')
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const workerd = cli.endsWith(join('publication-workerd', 'cli.mjs'))
function sourceDigests() {
  const platformSha256 = sha256(cli)
  if (!workerd) return { platformSha256 }
  const base = dirname(cli)
  return {
    platformSha256,
    workerSha256: sha256(join(base, 'worker.mjs')),
    wranglerSha256: sha256(join(base, 'wrangler.jsonc')),
    runnerSha256: sha256(resolve(base, '../../../primitives.org.ai/verification/workerd/run.mjs')),
  }
}
const report = {
  fixture: 'coordinated-release/v1', node: process.version, verifierSha256: sha256(new URL(import.meta.url)),
  observations: [], passed: false,
}
const dir = mkdtempSync(join(tmpdir(), 'qa-publication-'))

// Keep expected payloads here. The platform cannot choose the expected pair by labelling its release.
const R1 = { release: 'R1', site: 'Site 1', search: 'Search 1' }
const R2 = { release: 'R2', site: 'Site 2', search: 'Search 3' }
const response = (request, pair) => ({ status: 200, request, ...pair })
function check(actual, expected) {
  if ('request' in expected) return assert.deepEqual(actual, expected)
  for (const [name, value] of Object.entries(expected)) assert.deepEqual(actual[name], value, name)
  if (expected.status >= 400) {
    assert.match(actual.error, /\S/)
    for (const field of ['site', 'search']) assert.equal(field in actual, false)
  }
}

function negativeControl(name, claim) {
  const expected = response('control', R1)
  const row = { command: 'negative-control', arg: name, expected: { accepted: false }, actual: { claim, accepted: true } }
  report.observations.push(row)
  assert.throws(() => check(claim, expected), assert.AssertionError)
  row.actual.accepted = false
}

// Each invocation is a fresh process. No shared in-memory state can stand in for recovery.
function probe(command, arg, expected = { status: 200 }) {
  const row = { command, arg, expected }
  report.observations.push(row)
  const args = ['--no-warnings', cli, dir, command]
  if (arg !== undefined) args.push(String(arg))
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 10000 })
  if (result.error) throw result.error
  if (expected.exit !== undefined) {
    row.actual = { exit: result.status, output: result.stdout }
  } else {
    assert.equal(result.status, 0, result.stderr || command)
    row.actual = JSON.parse(result.stdout)
  }
  check(row.actual, expected)
  if (workerd && command === 'inspect') {
    const { owners } = row.actual
    assert.ok(Array.isArray(owners) && owners.length === 3, 'Expected root, site and search IDs')
    for (const id of owners) assert.match(id, /\S/)
    assert.equal(new Set(owners).size, 3, 'Expected distinct Durable Objects')
    report.owners ??= owners
    assert.deepEqual(owners, report.owners, 'Durable Object IDs changed across operations')
  }
}
const read = (id, pair) => probe('read', id, response(id, pair))
const begin = (id, { release, site }) => probe('begin', id, response(id, { release, site }))
const state = (release, searchHead, activations = [], effects = [], extra = {}) =>
  probe('inspect', undefined, { status: 200, release, searchHead, activations, effects, ...extra })

try {
  const sources = sourceDigests()
  Object.assign(report, sources)
  negativeControl('mixed', response('control', { ...R1, site: 'Site 2' }))
  negativeControl('mislabelled', response('control', { ...R2, release: 'R1' }))
  negativeControl('all-error', { status: 403, error: 'denied' })

  probe('init')
  read('baseline', R1)
  state('R1', 1)
  probe('stage-site-crash', undefined, { exit: 75, output: '' })
  state('R1', 1, [], [], { staged: { site: 2 } })
  probe('publish', 'incomplete', { status: 409 })
  read('restart', R1)

  probe('advance-search')
  probe('deny-publisher')
  probe('stage-search', undefined, { status: 403 })
  state('R1', 3)
  read('independent-edit', R1)
  begin('revoked-mid-read', R1)
  probe('deny-reader')
  probe('finish', 'revoked-mid-read', { status: 403 })
  probe('read', 'denied', { status: 403 })
  probe('allow-reader')
  probe('allow-publisher')
  probe('stage-search', undefined, { status: 409 })
  state('R1', 3)
  read('stale-plan', R1)

  probe('reconcile')
  probe('deny-publisher')
  probe('publish', 'revoked', { status: 403 })
  probe('allow-publisher')
  read('fully-staged', R1)
  begin('across-publish', R1)
  const activation = { key: 'activate', release: 'R2' }
  probe('publish-lost', activation.key, { exit: 75, output: '' })
  state('R2', 3, [activation])
  read('after-publish', R2)
  probe('finish', 'across-publish', response('across-publish', R1))
  for (let i = 0; i < 2; i++) probe('publish', activation.key, { status: 200, ...activation })
  state('R2', 3, [activation])

  const action = { key: 'one-order' }
  for (let i = 0; i < 2; i++) probe('act', action.key, { status: 200, ...action })
  state('R2', 3, [activation], [action])
  begin('across-rollback', R2)
  const rollback = { key: 'restore', release: 'R1' }
  probe('rollback', rollback.key, { status: 200, ...rollback })
  read('after-rollback', R1)
  probe('finish', 'across-rollback', response('across-rollback', R2))
  probe('publish', activation.key, { status: 200, ...activation })
  probe('act', action.key, { status: 200, ...action })
  state('R1', 3, [activation, rollback], [action])
  read('late-retry', R1)
  probe('missing-search', 1)
  probe('read', 'missing-pin', { status: 409 })
  assert.deepEqual(sourceDigests(), sources, 'Platform source changed during verification')
  report.passed = true
} catch (error) {
  report.failure = error.message
  process.exitCode = 1
} finally {
  rmSync(dir, { recursive: true, force: true })
  console.log(JSON.stringify(report))
}
