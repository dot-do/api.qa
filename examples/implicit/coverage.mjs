import { profile, transitions } from './profile.mjs'

// Reviewed by the verifier for the three pinned variants. A returned email has
// its own checks: testing the standalone field cannot discharge a provider's promise.
const email = 'Company.email'
const enrich = 'Company.enrich'
const grant = 'Entitlement.grant'
function claim(scenario, rule, probes, model) {
  const op = rule.includes('.') ? rule : scenario.split('.').slice(0, 2).join('.') + '.' + rule
  return { scenario, op, probes, ...(model ? { model } : {}) }
}
export const claims = [
  claim(email, 'type', ['monthly-boundary', 'weekly-boundary']),
  claim(email, 'format', ['monthly-boundary', 'invalid-address']),
  claim(email, 'deliverable', [
    'monthly-boundary',
    'missing-mail',
    'wrong-address',
    'undeliverable',
  ]),
  claim(email, 'maxAge', ['monthly-boundary', 'stale-mail', 'weekly-boundary', 'weekly-stale']),
  claim(enrich, 'type', ['directory-company', 'index-company']),
  claim(enrich, 'sameDomain', ['directory-company', 'wrong-domain']),
  claim(enrich, 'sourced', ['directory-company', 'index-company', 'no-fallback', 'missing-source']),
  claim(enrich, 'maxAge', ['directory-company', 'stale-company']),
  claim(enrich, email + '.type', ['directory-company', 'index-company']),
  claim(enrich, email + '.format', ['directory-company', 'malformed-company-mail']),
  claim(enrich, email + '.deliverable', [
    'directory-company',
    'negative-company-mail',
    'wrong-company-mail',
  ]),
  claim(enrich, email + '.maxAge', ['directory-company', 'weekly-company', 'weekly-fresh']),
  claim(grant, 'type', ['redelivery', 'other-tenant']),
  claim(
    grant,
    'oneGrant',
    [
      'competing-writers',
      'after-race',
      'after-retries',
      ...transitions.insert,
      ...transitions.reuse,
    ],
    ['oneGrant', 'success']
  ),
  claim(
    grant,
    'retrySafe',
    [
      'before-commit',
      'after-rollback',
      'lost-reply',
      'after-lost-reply',
      'redelivery',
      'third-delivery',
      'after-retries',
      ...transitions.reuse,
    ],
    ['retry']
  ),
  claim(
    grant,
    'tenantIsolation',
    [
      'foreign-tenant',
      'after-denials',
      'other-tenant',
      'after-retries',
      ...transitions.insert,
      ...transitions.deny,
    ],
    ['isolated', 'refused']
  ),
  claim(
    grant + '.denied',
    'deniedNoEffect',
    [
      'foreign-tenant',
      'unsettled',
      'after-denials',
      'revoked',
      'after-retries',
      ...transitions.deny,
    ],
    ['refused']
  ),
]

export function validateCoverage({ plan, contract }) {
  const { requirements } = JSON.parse(profile)
  const mapped = new Set()
  const remaining = new Map(claims.map((c) => [c.scenario + '/' + c.op, c]))
  if (remaining.size !== claims.length) throw Error('Duplicate coverage mapping')
  for (const { name, steps } of plan.cases) {
    const use = steps.find((s) => s.phase === 'when').op
    for (const { op, args } of steps.filter((s) => s.phase === 'then')) {
      const key = name + '/' + op
      const row = remaining.get(key)
      if (!row?.probes.length || args.value !== String(contract.obligations[name][op]))
        throw Error('Missing coverage or changed arguments for ' + key)
      for (const id of row.probes) {
        const req = requirements.find((r) => r.id === id)
        if (!req || (req.body.readLedger ? grant : req.body.op) !== use)
          throw Error('Wrong probe for ' + key)
        mapped.add(id)
      }
      remaining.delete(key)
    }
  }
  if (remaining.size || mapped.size !== requirements.length)
    throw Error('Incomplete plan or probe coverage')
}
