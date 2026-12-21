import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'
import { join } from 'node:path'
import { canonicalJson, sha256Hex } from '../../dist/src/digest.js'
import pins from './pins.json' with { type: 'json' }

export { pins }
export function grantTable(root) {
  return JSON.parse(readFileSync(join(root, 'verification/implicit/grant-table.json'), 'utf8'))
}

async function matches(value, expected) {
  const text = canonicalJson(value)
  return isDeepStrictEqual(value, JSON.parse(text)) && (await sha256Hex(text)) === expected
}

export async function checkDefinition(name, { contract, plan }) {
  const { revision, ...data } = contract
  if (revision !== pins[name].contract || !(await matches(data, revision)))
    throw Error(name + ' contract changed')
  if (!(await matches(plan, pins[name].plan))) throw Error(name + ' plan changed')
}

// Compile in a child with no need for credentials. Only run reviewed local fixtures.
export async function verifyDefinitions(root) {
  function compile(source) {
    const args = ['cli.mjs', 'plan']
    if (source) args.push('-')
    return JSON.parse(
      execFileSync(process.execPath, args, {
        input: JSON.stringify(source),
        encoding: 'utf8',
        cwd: join(root, 'verification/implicit'),
        env: {},
        timeout: 10000,
      })
    )
  }
  const base = compile()
  await checkDefinition('base', base)
  const { source } = base.contract
  const weekly = compile({
    ...source,
    Company: { ...source.Company, email: { type: 'VerifiedEmailAddress', with: { maxAge: '7d' } } },
  })
  const index = compile({
    ...source,
    Company: {
      ...source.Company,
      'enrich(domain)': { type: 'Company', with: { provider: 'index' } },
    },
  })
  await checkDefinition('weekly', weekly)
  await checkDefinition('index', index)
  return { base, weekly, index }
}
