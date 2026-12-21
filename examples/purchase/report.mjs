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
import requirements from './requirements.json' with { type: 'json' }

export { inspect }
const checkoutCode = '25f1ec94b715f38c091a8cbe41523ab4da8d420ea109c6db35666b512c223398'
const grantCode = 'eb7b90a70e8edc9b2e61b2251ee741747299b4185fa28285df872ba586bf75d4'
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
  ])
  if (checkout !== checkoutCode) throw Error('Unreviewed checkout source')
  const upstream = await grantSubject(root, 'transaction')
  if (upstream.candidate !== grantCode) throw Error('Unreviewed primitives program or compiler')
  const checker = await fingerprint(verifier, [
    'check.mjs',
    'judge.mjs',
    'observe.mjs',
    'proof.mjs',
    'report.mjs',
    'schedule.mjs',
    '../order-retry/OrderRetry.lean',
  ])
  const subject = {
    release: spec.release,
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
  return { subject, folder, root, policy, spec, program: read(folder, 'Key.lean') }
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
    purchase: {
      grantKey: subject.binding,
      origin: Object.hasOwn(spec, 'grantKey') ? 'release.json#grantKey' : spec.profile,
      obligation: policy.id,
      identity: ['tenant', 'issuer', 'localId'],
      offers: policy.required.map(({ id, issuer }) => ({ id, issuer })),
    },
  }
}

function grade(context, proof, observations) {
  const checkout =
    proof.status === 'proved'
      ? inspect(observations, context.policy)
      : { status: 'inconclusive', reason: 'No checked binding. Checkout withheld.' }
  return {
    proof,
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
  const proof = await proveBinding(ctx.root, ctx.program, ctx.subject.binding)
  const observations =
    proof.status === 'proved' ? await observe(ctx.folder, ctx.root, ctx.policy) : []
  if (!isDeepStrictEqual(ctx.subject, (await resolveSubject(options)).subject))
    throw Error('The subject changed during observation')
  return { subject: ctx.subject, observations, verdict: grade(ctx, proof, observations) }
}

export async function replay({ subject, observations }, options) {
  const ctx = await resolveSubject(options)
  if (!isDeepStrictEqual(ctx.subject, subject)) throw Error('Receipt subject changed')
  const proof = await proveBinding(ctx.root, ctx.program, ctx.subject.binding)
  return grade(ctx, proof, observations)
}
