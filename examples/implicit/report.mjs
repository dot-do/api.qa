import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { canonicalJson, sha256Hex } from '../../dist/src/digest.js'
import { judgeExpect } from '../../dist/src/expect.js'
import { claims, validateCoverage } from './coverage.mjs'
import { grantTable, pins, verifyDefinitions } from './definitions.mjs'
import { observe } from './observe.mjs'
import { expectedDigest, profile, target } from './profile.mjs'
import { proveGrant } from './proof.mjs'
import { reviewedSource, checkTransactionHost, proveTransaction } from './transaction.mjs'

const verifier = fileURLToPath(new URL('../../', import.meta.url))

// Scope the receipt to the local programs actually exercised, including compiled
// JS. These checksums detect drift. They do not authenticate a stored observation.
async function program(root, dirs, lock) {
  const paths = dirs.flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true })
      .filter((name) => /\.(?:m?js|json|lean)$/.test(name) && !name.endsWith('.test.mjs'))
      .map((name) => join(dir, name))
  )
  const files = []
  for (const path of [...paths, lock].sort())
    files.push([path, await sha256Hex(readFileSync(join(root, path), 'utf8'))])
  return sha256Hex(canonicalJson(files))
}

export { grantTable }

export async function subject(root, grantRuntime = 'node') {
  if (!['node', 'transaction'].includes(grantRuntime)) throw Error('Unknown grant runtime')
  if (grantRuntime === 'transaction') await checkTransactionHost(root)
  if ((await sha256Hex(profile)) !== expectedDigest) throw Error('Unreviewed profile')
  return {
    grantRuntime,
    ...(grantRuntime === 'transaction' ? { transactionSource: reviewedSource } : {}),
    contracts: structuredClone(pins),
    profile: expectedDigest,
    candidate: await program(
      root,
      ['verification/implicit', 'packages/graphdl/dist', 'packages/digital-specs/src'],
      'pnpm-lock.yaml'
    ),
    verifier: await program(verifier, ['examples/implicit', 'dist/src'], 'package-lock.json'),
    node: process.versions.node,
    sqlite: process.versions.sqlite,
  }
}

async function requireSubject(root, pin, runtime) {
  if (!isDeepStrictEqual(await subject(root, runtime), pin))
    throw Error('Review the changed subject before replay')
}

export async function capture(root, pin, runtime = 'node') {
  await requireSubject(root, pin, runtime)
  const profiles = await verifyDefinitions(root)
  for (const definition of Object.values(profiles)) validateCoverage(definition)
  const report = await observe(root, profiles, runtime)
  await requireSubject(root, pin, runtime)
  return {
    subject: pin,
    observations: report.evidence.items.filter((ev) => ev.role.startsWith('pinned:')),
  }
}

// This profile uses literal endpoint expectations, no interpolation or captures.
// Grade exactly the ordered schedule, separately from the model check.
function judge(observations) {
  const { requirements } = JSON.parse(profile)
  const byRole = new Map()
  let previous = -1
  for (const ev of observations) {
    const index = requirements.findIndex((req) => 'pinned:' + req.id === ev.role)
    if (index <= previous) throw Error('Unexpected, duplicate or out-of-order observation')
    const req = requirements[index]
    if (ev.method !== req.method || ev.url !== target + req.path)
      throw Error('Observation target mismatch')
    previous = index
    byRole.set(ev.role, ev)
  }
  const results = new Map()
  const groups = new Map()
  for (const req of requirements) {
    const use = req.body.readLedger ? 'Entitlement.grant' : req.body.op
    if (!groups.has(use)) groups.set(use, [])
    groups.get(use).push(req.id)
    const ev = byRole.get('pinned:' + req.id)
    if (!ev || ev.status == null || ev.truncated || ev.error) {
      results.set(req.id, { status: 'inconclusive', reason: 'Missing or incomplete observation' })
      continue
    }
    const problems = judgeExpect(ev, req.expect)
    results.set(req.id, problems.length ? { status: 'fail', problems } : { status: 'pass' })
  }
  function status(ids) {
    const states = ids.map((id) => results.get(id)?.status)
    if (states.includes('fail')) return 'fail'
    return states.length && states.every((s) => s === 'pass') ? 'pass' : 'inconclusive'
  }
  const implementation = Array.from(groups, ([use, ids]) => ({
    use,
    status: status(ids),
    checked: ids.filter((id) => results.get(id).status !== 'inconclusive').length,
    total: ids.length,
    findings: ids
      .filter((id) => results.get(id).status !== 'pass')
      .map((id) => ({ id, ...results.get(id) })),
  }))
  return { implementation, claims: claims.map((c) => ({ ...c, probeStatus: status(c.probes) })) }
}

export async function replay(root, { subject: pin, observations }, runtime = 'node') {
  await requireSubject(root, pin, runtime)
  const graded = judge(observations)
  const grantModel = await proveGrant(grantTable(root))
  return {
    grantModel,
    ...(runtime === 'transaction' ? { grantTransaction: await proveTransaction(root) } : {}),
    ...graded,
    implementationProof: 'unproved',
    deployment: 'unobserved',
    attested: false,
  }
}
