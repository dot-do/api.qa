import { isDeepStrictEqual as same } from 'node:util'
import profile from './profile.json' with { type: 'json' }
import sources from '../sources/requirements.json' with { type: 'json' }
import { createHash } from 'node:crypto'
import { canonicalJson } from '../../dist/src/digest.js'
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function requireProof(model, program, proof) {
  const missing = []
  if (model.status !== 'proved' || model.theorem !== 'verifiedSelection')
    missing.push('selection rule')
  if (
    !program ||
    !proof ||
    proof.status !== 'proved' ||
    proof.theorem !== 'verifiedComposition' ||
    proof.subject !== digest(program)
  )
    missing.push('certified lookup, append arguments and receipt')
  return {
    profile: profile.id,
    model: model.status,
    composition: missing.length ? 'unproved' : 'proved',
    missing,
    build: missing.length ? 'blocked' : 'eligible for Test',
  }
}
export function checkContract(name, artifact) {
  const { contract, plan } = artifact
  if (
    !Object.hasOwn(profile.providers, name) ||
    profile.providers[name].operation !== sources.providers[name].operation
  )
    throw Error('unapproved provider')
  const verb = profile.verb
  const use = contract.uses[verb]
  if (
    !same(Object.keys(contract.uses), [verb]) ||
    contract.conflicts.length ||
    use.type !== 'Selection' ||
    use.key !== 'select(id)' ||
    !same(use.input, profile.input) ||
    !same(use.requires, profile.requires) ||
    !same(use.guards, profile.guards) ||
    !same(use.ensures, profile.ensures) ||
    !same(use.otherwise, profile.otherwise) ||
    !same(use.defaults, { provider: name }) ||
    !same(contract.obligations, profile.claims)
  )
    throw Error('missing or weakened requirement')
  const local = contract.source.Record['select(id)'].with ?? {}
  const expectedOrigins = Object.fromEntries(
    Object.keys({
      ...profile.requires,
      ...profile.guards,
      ...profile.ensures,
      ...profile.otherwise,
      provider: name,
    }).map((k) => [k, Object.hasOwn(local, k) ? verb : 'selection@1/' + verb])
  )
  if (
    !same(use.origins, expectedOrigins) ||
    !same(use.includes, []) ||
    contract.registry !== 'cf1e0dabfce94d072f4b66d90e772505a58cec9780e3c54a6abe011f1593c2c9'
  )
    throw Error('unexpected catalog or provenance')
  const { revision, ...body } = contract
  if (revision !== digest(canonicalJson(body))) throw Error('wrong contract revision')
  if (
    !same(
      plan.cases.map((c) => c.name),
      Object.keys(profile.claims)
    )
  )
    throw Error('missing Digital Specs case')
  const assertions = {}
  for (const claims of Object.values(profile.claims))
    for (const [id, value] of Object.entries(claims))
      assertions[id + '@1'] = { inputs: { value: typeof value }, then: id + ' equals <value>' }
  if (plan.vocabulary !== 'selection@1' || !same(artifact.assertions, assertions))
    throw Error('incorrect assertion types')
  for (const c of plan.cases) {
    const given =
      c.name === verb
        ? [...Object.keys(profile.requires), ...Object.keys(profile.guards)]
        : ['guardFailed']
    const expected = [
      ...given.map((k) => ['given', verb + '.' + k, {}]),
      ['when', verb, {}],
      ...Object.entries(profile.claims[c.name]).map(([id, value]) => [
        'then',
        id,
        { value: String(value) },
      ]),
    ]
    if (
      c.proposedPolicy !== 'required' ||
      !same(
        c.steps.map((s) => [s.phase, s.op, s.args]),
        expected
      ) ||
      c.steps.some((s) => s.vocabulary !== 'selection@1')
    )
      throw Error('incomplete Digital Specs coverage')
  }
  return profile.providers[name].tag
}
