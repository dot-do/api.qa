// Source-only assembly. Never import, fetch or run publisher data here.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { proveSelection } from './proof.mjs'
const name = process.argv[2]
const expand = name === '--expand'
const existing = process.argv[3] === '--reuse-purchase-test'
const pattern = existing ? /^qa-purchase-test-[a-z0-9]{8,14}$/ : /^qa-source-test-[a-z0-9]{8,14}$/
if ((!expand && !pattern.test(name)) || process.argv.length !== (existing ? 4 : 3))
  throw Error('Use a dedicated private Test name')
const className = existing ? 'PurchaseTest' : 'SourceRecord'
const dir = expand ? null : mkdtempSync(join(tmpdir(), 'source-check-'))
const root = fileURLToPath(new URL('./', import.meta.url))
const sb = resolve(process.env.SB ?? '../sb', 'spec/examples/first-five')
const hash = createHash('sha256')
const inputs = new Map()
function add(target, source) {
  const bytes = readFileSync(source)
  inputs.set(target, bytes)
  if (dir) {
    const file = join(dir, target)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
  }
  hash.update(target + '\0' + bytes.byteLength + '\0').update(bytes)
}
for (const file of ['catalog.mjs', 'capabilities.mjs']) add('owner/' + file, join(sb, file))
for (const file of ['worker.mjs', 'read.mjs', 'state.mjs', 'catalog.json', 'selection.json'])
  add('owner/sources/' + file, join(sb, 'sources', file))
if (existing) add('owner/existing.mjs', join(root, 'existing.mjs'))
const ownerRevision = hash.copy().digest('hex')
for (const file of ['probe.mjs', 'publisher.mjs', 'requirements.json'])
  add('probe/' + file, join(root, file))
for (const file of ['expect.js', 'schema.js', 'http.js'])
  add('probe/core/' + file, join(root, '../../dist/src', file))
const decisions = inputs.get('owner/sources/selection.json').toString('utf8')
const proof = await proveSelection(decisions)
if (proof.status !== 'proved')
  throw Error('Selection model inconclusive. Run proof.mjs for details.')
hash.update(proof.challenge)
const revision = hash.digest('hex')
// Inspection has no writes, no network calls and no import of candidate code.
// Keep Builder declarations and the verifier's expectations separate.
const definitions = JSON.parse(inputs.get('owner/sources/catalog.json'))
const policy = JSON.parse(inputs.get('probe/requirements.json'))
const providers = Object.keys(policy.providers)
if (
  policy.profile !== 'public-record@1' ||
  policy.page !== 2 ||
  providers.slice().sort().join(',') !== 'crossref,gleif,npm,pypi,usgs' ||
  Object.keys(definitions).length !== providers.length ||
  providers.some((p) => definitions[p] !== policy.providers[p].operation)
)
  throw Error('The source catalog and independent requirements disagree')

if (expand) {
  console.log(
    JSON.stringify(
      {
        revision,
        ownerRevision,
        declarations: { origin: 'Builder sources/catalog.json', definitions },
        expectations: { origin: 'api.qa sources/requirements.json', ...policy },
        conditionalWrites: {
          origin: 'Builder sources/selection.json',
          inputs: ['committed key', 'same intent', 'expected version is current'],
          decisions: JSON.parse(decisions),
        },
        model: {
          ...proof,
          assumptions: [
            'one immutable edition',
            'validated request and key',
            'serial atomic commits',
            'persistent first replies',
          ],
        },
        observations: {
          implementation: 'requires a remote run',
          deployment: 'unverified',
          payments: 'out of scope',
        },
      },
      null,
      2
    )
  )
} else {
  const vars = { OWNER: name, REVISION: ownerRevision }
  const common = {
    workers_dev: false,
    preview_urls: false,
    observability: { enabled: false },
    compatibility_date: '2026-01-15',
    compatibility_flags: ['nodejs_compat'],
    vars,
  }
  const owner = {
    ...common,
    name,
    main: existing ? 'existing.mjs' : 'sources/worker.mjs',
    durable_objects: { bindings: [{ name: 'RECORDS', class_name: className }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: [className] }],
  }
  const probe = {
    ...common,
    name: name + '-probe',
    main: 'probe.mjs',
    vars: { ...vars, REVISION: revision, OWNER_REVISION: ownerRevision },
    services: [
      { binding: 'RECORDS', service: name },
      { binding: 'CONTROL', service: name, entrypoint: 'TestOperator' },
    ],
  }
  for (const [key, config] of Object.entries({ owner, probe }))
    writeFileSync(join(dir, key, 'wrangler.json'), JSON.stringify(config, null, 2) + '\n')
  console.log(JSON.stringify({ dir, name, revision, ownerRevision, proof: proof.challenge }))
}
