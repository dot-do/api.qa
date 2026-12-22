// Trusted source-only packaging. The owner has no application entrypoint
// apart from the shared host. The publisher and ledger run only on Cloudflare.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { canonicalJson } from '../../dist/src/digest.js'
import { certify, here, ownerRoot, primitives } from './certify.mjs'
import { digest } from './policy.mjs'
import profile from './profile.json' with { type: 'json' }

const hash = (object) => digest(canonicalJson(object))
const read = (root, paths) => Object.fromEntries(paths.map((p) => [p, readFileSync(join(root, p))]))
const hashes = (files) =>
  Object.fromEntries(Object.entries(files).map(([p, body]) => [p, digest(body)]))
const json = (o) => Buffer.from(JSON.stringify(o, null, 2) + '\n')
export const versionId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const testName = /^qa-purchase-test-[a-z0-9]{8,14}$/
const data = 'composition/select.bin'
const common = {
  workers_dev: false,
  preview_urls: false,
  observability: { enabled: false },
  compatibility_date: '2026-01-15',
  compatibility_flags: ['nodejs_compat'],
}

function compilerDigest() {
  const paths = [
    'catalog.json',
    'compile.mjs',
    '../implicit/compile.mjs',
    '../implicit/contract.mjs',
    '../../pnpm-lock.yaml',
  ]
  for (const [folder, ext] of [
    ['../../packages/graphdl/dist', '.js'],
    ['../../packages/digital-specs/src', '.mjs'],
  ]) {
    for (const file of readdirSync(join(primitives, folder), { recursive: true }))
      if (file.endsWith(ext)) paths.push(folder + '/' + file)
  }
  return hash(hashes(read(primitives, paths)))
}

export async function assemble(name, owner, version) {
  if (!testName.test(owner) || (version !== undefined && !versionId.test(version)))
    throw Error('Use only the dedicated v1 private Test slot and its deployed version')
  const { artifact, bytes, report } = await certify(name)
  const host = read(ownerRoot, [
    'catalog.mjs',
    'capabilities.mjs',
    'sources/read.mjs',
    'sources/catalog.json',
    'composition/execute.mjs',
    'composition/worker.mjs',
    'composition/existing.mjs',
  ])
  if (JSON.parse(host['sources/catalog.json'])[name] !== profile.providers[name].operation)
    throw Error('source mismatch')
  const main = {
    ...common,
    main: 'composition/existing.mjs',
    version_metadata: { binding: 'VERSION' },
    rules: [{ type: 'Data', globs: ['**/*.bin'], fallthrough: true }],
    durable_objects: { bindings: [{ name: 'RECORDS', class_name: 'PurchaseTest' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['PurchaseTest'] }],
  }
  const policy = hash(
    hashes(
      read(here, [
        'certify.mjs',
        'Bridge.lean',
        'profile.json',
        'policy.mjs',
        'prepare.mjs',
        'verify.mjs',
        'control.mjs',
        '../implicit/proof.mjs',
        '../sources/proof.mjs',
        '../sources/Selection.lean',
        '../sources/requirements.json',
        '../../dist/src/digest.js',
      ])
    )
  )
  const proofs = hash({
    selection: report.modelChallenge,
    program: digest(readFileSync(join(primitives, 'Program.lean'))),
    bridge: digest(readFileSync(join(here, 'Bridge.lean'))),
    lean: '4.24.0',
    axioms: report.proof.axioms,
  })
  const certified = {
    name,
    contract: report.contract,
    plan: hash(artifact.plan),
    compiler: compilerDigest(),
    proofs,
    policy,
    executor: hash(hashes(host)),
    config: hash(main),
    program: report.proof.subject,
    challenge: report.proof.challenge,
    refutations: report.controls.map((x) => x.challenge),
  }
  const build = hash(certified)
  const vars = { SOURCE: name, PROGRAM: certified.program, BUILD: build }
  const files = {
    owner: {
      ...host,
      [data]: Buffer.from(bytes),
      'wrangler.json': json({ ...main, name: owner, vars }),
    },
  }
  const manifest = { ...certified, build }
  if (version) {
    const verifier = {
      ...read(here, ['probe.mjs', 'profile.json']),
      ...read(join(here, '../sources'), ['publisher.mjs', 'requirements.json']),
    }
    for (const file of ['expect.js', 'schema.js', 'http.js'])
      verifier['core/' + file] = readFileSync(join(here, '../../dist/src', file))
    const config = {
      ...common,
      name: owner + '-probe',
      main: 'probe.mjs',
      services: [
        { binding: 'SERVICE', service: owner },
        { binding: 'CONTROL', service: owner, entrypoint: 'Control' },
        { binding: 'AUDIT', service: owner, entrypoint: 'Audit' },
      ],
    }
    const observer = hash({ code: hashes(verifier), config, policy })
    const subject = hash({ observer, owner, build, version })
    Object.assign(manifest, { version, observer, subject })
    const bindings = { ...vars, OWNER: owner, TARGET: version, SUBJECT: subject }
    files.probe = { ...verifier, 'wrangler.json': json({ ...config, vars: bindings }) }
  }
  return { manifest, files }
}

// Re-read the upload tree. A digest in a label cannot substitute for bytes.
export function inspect(dir, { files, manifest }) {
  for (const [part, contents] of Object.entries(files)) {
    const root = join(dir, part)
    const list = []
    function walk(folder) {
      for (const e of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, e.name)
        if (e.isDirectory() && folder === root && e.name === '.wrangler') continue
        if (e.isDirectory()) walk(path)
        else if (e.isFile()) list.push(relative(root, path))
        else throw Error('unexpected source link')
      }
    }
    walk(root)
    if (part === 'owner' && digest(readFileSync(join(root, data))) !== manifest.program)
      throw Error('program substitution')
    if (hash(hashes(read(root, list))) !== hash(hashes(contents))) throw Error('package mismatch')
  }
}

export function stage(bundle) {
  const dir = mkdtempSync(join(tmpdir(), 'composition-'))
  for (const [part, contents] of Object.entries(bundle.files))
    for (const [file, body] of Object.entries(contents)) {
      const path = join(dir, part, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, body, { flag: 'wx' })
    }
  inspect(dir, bundle)
  return dir
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [name, owner, version, ...extra] = process.argv.slice(2)
  if (extra.length) throw Error('Pass a provider, private Test name and optionally its version')
  const start = performance.now()
  const bundle = await assemble(name, owner, version)
  const dir = stage(bundle)
  console.log(
    JSON.stringify({ dir, ...bundle.manifest, elapsedMs: Math.round(performance.now() - start) })
  )
}
