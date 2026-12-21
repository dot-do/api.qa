// Source-only assembly. This command may never execute buyer inputs locally.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { revision as reviewed, observer } from './revision.mjs'
import { resolveSubject } from '../report.mjs'

const name = process.argv[2]
if (!/^qa-purchase-test-[a-z0-9]{8,14}$/.test(name))
  throw Error('Use a fresh qa-purchase-test- name with a unique suffix')
const { folder, root, platform, subject } = await resolveSubject({ durable: true })
if (subject.binding !== 'order') throw Error('Review the purchase binding first')
const here = fileURLToPath(new URL('./', import.meta.url))
const destination = mkdtempSync(join(tmpdir(), 'purchase-cloud-'))
const digest = createHash('sha256')
function add(path, from) {
  const content = readFileSync(from)
  const target = join(destination, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  digest.update(path + '\0' + content.byteLength + '\0').update(content)
}
add('owner/worker.mjs', join(here, 'owner.mjs'))
add('owner/grant-table.json', join(root, 'verification/implicit/grant-table.json'))
for (const file of ['worker.mjs', 'settlement.mjs', 'policy.json'])
  add('owner/platform/' + file, join(platform, 'spec/examples/settlement', file))
for (const file of ['catalog.mjs', 'capabilities.mjs'])
  add('owner/sb/' + file, join(folder, '..', file))
for (const file of ['access.mjs', 'release.json', 'fulfill.mjs', 'delivery.json'])
  add('owner/sb/purchase/' + file, join(folder, file))
add('owner/sb/purchase/batch/shop.mjs', join(folder, 'batch/shop.mjs'))
add('probe/batch.mjs', join(here, 'batch.mjs'))
add('probe/worker.mjs', join(here, 'probe.mjs'))
add('probe/requirements.json', join(here, '../requirements.json'))
const baseline = digest.copy().digest('hex')
if (process.argv[3] === '--baseline') {
  console.log(baseline)
  process.exit(0)
}
if (baseline !== '8389eccbb40a6a088871e04706183b13911c61dcf07a981f03ff3b730bd4af7c')
  throw Error('The frozen runtime, starting catalog or observer changed')
for (const file of ['programs.json', 'extensions.mjs'])
  add('owner/sb/purchase/batch/' + file, join(folder, 'batch', file))
add('probe/cases.mjs', join(folder, 'batch/cases.mjs'))
const revision = digest.digest('hex')
if (revision !== reviewed) throw Error('Review the changed Test sources before assembly')
const extra = readFileSync(join(here, 'isolation.mjs'))
if (createHash('sha256').update(extra).digest('hex') !== observer)
  throw Error('Review the changed access observer')
writeFileSync(join(destination, 'probe/isolation.mjs'), extra)
const common = {
  main: 'worker.mjs',
  workers_dev: false,
  preview_urls: false,
  compatibility_date: '2026-01-15',
  compatibility_flags: ['nodejs_compat'],
  observability: { enabled: false },
  vars: { REVISION: revision },
}
const owner = {
  ...common,
  name,
  durable_objects: { bindings: [{ name: 'PURCHASES', class_name: 'PurchaseTest' }] },
  migrations: [{ tag: 'v1', new_sqlite_classes: ['PurchaseTest'] }],
}
const probe = {
  ...common,
  name: name + '-probe',
  main: 'isolation.mjs',
  vars: { ...common.vars, OBSERVER: observer },
  services: [{ binding: 'PRIVATE_TEST', service: name }],
}
for (const [key, value] of Object.entries({ owner, probe }))
  writeFileSync(join(destination, key, 'wrangler.json'), JSON.stringify(value, null, 2) + '\n')
console.log(JSON.stringify({ destination, revision, observer, name }))
