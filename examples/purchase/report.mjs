import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { canonicalJson, sha256Hex } from '../../dist/src/digest.js'
import { subject as grantSubject } from '../implicit/report.mjs'
import { inspect } from './judge.mjs'
import { observe } from './observe.mjs'
import { proveBinding } from './proof.mjs'
import { proveRecovery } from './settlement.mjs'
import { proveTransaction } from '../implicit/transaction.mjs'
import { revision as cloudTest, observer as cloudObserver } from './cloud/revision.mjs'
import catalog from './guarantees.json' with { type: 'json' }
import requirements from './requirements.json' with { type: 'json' }

export { inspect }
const checkoutCode = '83420720360804273f91fa666e341af663ee5baeec852a5aa5e487c328132bbe'
const settlementCode = 'a92b1577c329721fa99fec044ffa375af8a6318a5e70b032b388afd0897240a0'
const grantCode = 'eb7b90a70e8edc9b2e61b2251ee741747299b4185fa28285df872ba586bf75d4'
const catalogRevision = 'd5be7cbe1d909236dacbe1339303420e7b11760de30875a9768c0a28714f5fcc'
const verifier = fileURLToPath(new URL('./', import.meta.url))
const read = (dir, path) => readFileSync(join(dir, path), 'utf8')
const hash = (value) => sha256Hex(canonicalJson(value))

async function fingerprint(dir, files) {
  return hash(
    await Promise.all(files.map(async (file) => [file, await sha256Hex(read(dir, file))]))
  )
}

// The verifier owns the required offers. The candidate cannot remove an
// obligation by omitting the corresponding Product, field or claim.
export async function resolveSubject({
  root = resolve(process.env.PRIMITIVES ?? '../primitives.org.ai'),
  sb = resolve(process.env.SB ?? '../sb'),
  policy = requirements,
  guarantees = catalog,
  durable = false,
  platform = resolve(process.env.PLATFORM ?? '../platform'),
} = {}) {
  const example = join(sb, 'spec/examples/first-five')
  const folder = join(example, 'purchase')
  const spec = JSON.parse(read(folder, 'release.json'))
  const { grantKey = 'order', ...rest } = spec
  if (
    !policy.required.length ||
    !isDeepStrictEqual(rest, {
      profile: policy.profile,
      release: policy.release,
      market: policy.market,
      definition: { Entitlement: { 'grant(payment)': 'Entitlement' } },
      offers: policy.required,
    })
  )
    throw Error('The definition or an Offer differs from the verifier requirements')

  const checkout = await fingerprint(example, [
    'capabilities.mjs',
    'catalog.mjs',
    'checkout.mjs',
    'purchase/Key.lean',
    'purchase/purchases.mjs',
    'purchase/observe.mjs',
    'purchase/access.mjs',
  ])
  if (checkout !== checkoutCode) throw Error('Unreviewed checkout source')
  const upstream = await grantSubject(root, 'transaction')
  if (upstream.candidate !== grantCode) throw Error('Unreviewed primitives program or compiler')
  let settlement, table
  if (durable) {
    if (
      (await hash(guarantees)) !== catalogRevision ||
      policy.id !== guarantees[1].id ||
      policy.profile !== guarantees[1].origin
    )
      throw Error('Unreviewed guarantee catalog')
    const owner = join(platform, 'spec/examples/settlement')
    settlement = await fingerprint(owner, ['policy.json', 'settlement.mjs', 'sqlite.mjs'])
    if (settlement !== settlementCode) throw Error('Unreviewed Platform settlement source')
    table = JSON.parse(read(owner, 'policy.json'))
  }
  const checker = await fingerprint(verifier, [
    'check.mjs',
    'judge.mjs',
    'observe.mjs',
    'proof.mjs',
    'report.mjs',
    'schedule.mjs',
    'settlement.mjs',
    'Settlement.lean',
    '../order-retry/OrderRetry.lean',
  ])
  const subject = {
    release: spec.release,
    ...(durable
      ? {
          settlement,
          mode: 'restart',
          policyTable: await hash(table),
          guarantees: catalogRevision,
          cloudTest,
          cloudObserver,
        }
      : { mode: 'memory' }),
    binding: grantKey,
    definition: await hash(spec),
    contract: policy.definition,
    plan: policy.plan,
    requirements: await hash(policy),
    checkout,
    grant: upstream.candidate,
    checker,
    grantChecker: upstream.verifier,
    node: upstream.node,
    sqlite: upstream.sqlite,
  }
  return {
    subject,
    folder,
    root,
    policy,
    spec,
    durable,
    platform,
    table,
    guarantees: structuredClone(guarantees),
    program: read(folder, 'Key.lean'),
  }
}

async function checkPlan({ root, spec, policy }) {
  const output = execFileSync(process.execPath, ['verification/implicit/cli.mjs', 'plan', '-'], {
    cwd: root,
    input: JSON.stringify(spec.definition),
    encoding: 'utf8',
    env: {},
    timeout: 10000,
  })
  const {
    contract: { revision, ...resolved },
    plan,
  } = JSON.parse(output)
  if (
    revision !== policy.definition ||
    (await hash(resolved)) !== revision ||
    (await hash(plan)) !== policy.plan
  )
    throw Error('Resolved contract or compiled Digital Specs plan changed')
  return { ...resolved, revision }
}

// Viewing the inherited choice must not write an explicit override. Keep the
// checkout profile separate from the compiler's own catalog and origins.
export async function expand(options) {
  const ctx = await resolveSubject(options)
  const { spec, subject, policy } = ctx
  return {
    release: spec.release,
    definition: subject.definition,
    contract: await checkPlan(ctx),
    plan: subject.plan,
    ...(ctx.durable
      ? {
          settlement: { source: subject.settlement, table: ctx.table },
          guarantees: {
            revision: subject.guarantees,
            cloudTest: subject.cloudTest,
            cloudObserver: subject.cloudObserver,
            entries: ctx.guarantees,
          },
        }
      : {}),
    purchase: {
      grantKey: subject.binding,
      origin: Object.hasOwn(spec, 'grantKey') ? 'release.json#grantKey' : spec.profile,
      obligation: policy.id,
      identity: ['tenant', 'issuer', 'localId'],
      offers: policy.required.map(({ id, issuer }) => ({ id, issuer })),
    },
  }
}

async function proofs(ctx) {
  const transaction = ctx.durable ? await proveTransaction(ctx.root) : undefined
  const proof = await proveBinding(ctx.root, ctx.program, ctx.subject.binding)
  const recovery =
    ctx.durable && proof.status === 'proved' ? await proveRecovery(ctx, ctx.table) : undefined
  return {
    proof,
    transaction,
    recovery,
    ready:
      proof.status === 'proved' &&
      (!ctx.durable || (transaction.status === 'proved' && recovery?.status === 'proved')),
  }
}
function grade(context, { proof, transaction, recovery, ready }, observations) {
  const checkout = ready
    ? inspect(observations, context.policy, { durable: context.durable })
    : { status: 'inconclusive', reason: 'Required proof unavailable. Checkout withheld.' }
  // A shared trace failure withholds conformance for every claim that uses it.
  // An unsigned remote summary never upgrades a local receipt.
  const current = [transaction, proof, recovery]
  const guarantees =
    context.durable &&
    context.guarantees.map(({ id, theorem, observe }) => {
      const checked = theorem && current.find((p) => p?.theorem === theorem)
      const formal =
        theorem === null
          ? 'unproved'
          : (checked?.status ??
            (theorem === 'verifiedBinding' && proof.status === 'refuted'
              ? 'refuted'
              : 'inconclusive'))
      return {
        id,
        theorem,
        formal,
        observe,
        observation: observe === 'checkout' ? checkout.status : 'unobserved',
      }
    })
  return {
    proof,
    ...(context.durable ? { transaction, guarantees } : {}),
    ...(recovery
      ? {
          recovery,
          settlementScope:
            'Exact decision table, serial model, stable purchase and terms, trusted authority and eligibility, atomic durable receipts. Host and real payments unproved.',
        }
      : {}),
    checkout,
    scope:
      'Empty ledger, two authorized and settled requests under serial SQL assumptions. First commits and loses its reply. Second completes.',
    implementationProof: 'unproved',
    fulfillment: 'unobserved',
    deployment: 'unobserved',
    release: 'unverified',
    attested: false,
  }
}

export async function capture(options) {
  const ctx = await resolveSubject(options)
  await checkPlan(ctx)
  const proof = await proofs(ctx)
  const observations = proof.ready
    ? await observe(ctx.folder, ctx.root, ctx.policy, {
        durable: ctx.durable,
        platform: ctx.platform,
      })
    : []
  if (!isDeepStrictEqual(ctx.subject, (await resolveSubject(options)).subject))
    throw Error('The subject changed during observation')
  return { subject: ctx.subject, observations, verdict: grade(ctx, proof, observations) }
}

export async function replay({ subject, observations }, options) {
  const ctx = await resolveSubject(options)
  if (!isDeepStrictEqual(ctx.subject, subject)) throw Error('Receipt subject changed')
  await checkPlan(ctx)
  const proof = await proofs(ctx)
  return grade(ctx, proof, observations)
}
