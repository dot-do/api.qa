// Source-only checker. All submitted byte values are integers. Candidate
// programs cannot contribute theorem text, tactics or a replacement judge.
import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual as same } from 'node:util'
import { checkLean } from '../implicit/proof.mjs'
import { proveSelection } from '../sources/proof.mjs'
import { checkContract, digest, requireProof } from './policy.mjs'
import profile from './profile.json' with { type: 'json' }

export const here = fileURLToPath(new URL('./', import.meta.url))
export const ownerRoot = resolve(process.env.SB, 'spec/examples/first-five')
export const primitives = resolve(process.env.PRIMITIVES, 'verification/composition')
const read = (f) => readFileSync(f, 'utf8')
const programPin = '195fc3080e650621f49528f6e36d207c0b264b02903c175c424cc7b10df2c020'

export function compile(name) {
  if (!Object.hasOwn(profile.providers, name)) throw Error('unknown source')
  const declaration = join(ownerRoot, 'composition', name + '.json')
  const table = join(ownerRoot, 'sources/selection.json')
  // This trusted checkout builds in a separate process. The proof checker
  // independently decodes the resulting bytes and uses its own profile.
  const artifact = JSON.parse(
    execFileSync(process.execPath, [join(primitives, 'compile.mjs'), declaration, table], {
      encoding: 'utf8',
      timeout: 15000,
    })
  )
  if (!same(artifact.contract.source, JSON.parse(read(declaration))))
    throw Error('definition mismatch')
  const { program } = artifact
  if (
    !Array.isArray(program) ||
    program.length !== 20 ||
    !program.every((n) => Number.isInteger(n) && n >= 0 && n < 256)
  )
    throw Error('expected a 20-byte program')
  const bytes = Uint8Array.from(program)
  const tag = checkContract(name, artifact)
  return { artifact, bytes, tag, decisions: read(table) }
}

export function challenge(tag, bytes, control) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 20 || ![1, 2].includes(tag))
    throw Error('invalid subject')
  const code = read(join(primitives, 'Program.lean'))
  if (digest(code) !== programPin) throw Error('unreviewed instruction semantics')
  if (control !== undefined && !['Reply', 'Write'].includes(control))
    throw Error('unsupported control')
  const target = control ? 'refuted' + control : 'verifiedComposition'
  const theorem = control
    ? 'theorem ' +
      target +
      ' : Conformance.Wrong' +
      control +
      ' ' +
      tag +
      ' candidate :=\n' +
      '  Conformance.wrong' +
      control +
      ' ' +
      tag +
      ' candidate ((RecordProgram.decode candidate).get (by rfl)) rfl rfl rfl'
    : 'theorem verifiedComposition : Conformance.Certified ' +
      tag +
      ' candidate :=\n' +
      '  Conformance.certify ' +
      tag +
      ' candidate rfl'
  const input = [
    read(join(here, '../sources/Selection.lean')),
    code,
    read(join(here, 'Bridge.lean')),
    'def candidate : List Nat := [' + [...bytes].join(', ') + ']',
    theorem,
    '#print axioms ' + target,
    '',
  ].join('\n')
  return { target, input }
}

export async function checkProgram(tag, bytes, control) {
  const { target, input } = challenge(tag, bytes, control)
  const proof = await checkLean(input, target, ['propext', 'Quot.sound'])
  return { ...proof, subject: digest(bytes) }
}

export async function certify(name) {
  const build = compile(name)
  const { artifact, tag, bytes, decisions } = build
  const model = await proveSelection(decisions)
  const proof = await checkProgram(tag, bytes)
  const gate = requireProof(model, bytes, proof)
  if (gate.build === 'blocked') throw Error(proof.reason ?? model.reason ?? 'composition unproved')
  // This changes an instruction, never a publisher record.
  const controls = []
  for (const [op, index] of [
    ['Reply', 19],
    ['Write', 17],
  ]) {
    const wrong = bytes.slice()
    wrong[index] = 1
    const check = await checkProgram(tag, wrong, op)
    if (check.status !== 'proved')
      throw Error(check.reason ?? 'expected a checked negative control')
    controls.push({ ...check, status: 'refuted' })
  }
  return {
    artifact,
    bytes,
    report: {
      ...gate,
      name,
      contract: artifact.contract.revision,
      cases: artifact.plan.cases.map((c) => c.name),
      modelChallenge: model.challenge,
      proof,
      controls,
      implementation: 'unproved',
      deployment: 'unobserved',
    },
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [name, option] = process.argv.slice(2)
  if (option === '--challenge') {
    const { tag, bytes } = compile(name)
    process.stdout.write(challenge(tag, bytes).input)
  } else {
    const { report, artifact } = await certify(name)
    console.log(JSON.stringify(option === '--expand' ? { report, ...artifact } : report))
  }
}
