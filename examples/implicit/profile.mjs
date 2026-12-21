import { canonicalJson } from '../../dist/src/digest.js'
import { pins } from './definitions.mjs'

// Operator-owned inputs and expected observations. Nothing from the candidate
// supplies an answer key. Dates are UTC day numbers in this fixture.
const address = 'hello@fern.example'
const mail = { address, deliverable: true, day: 70, source: 'mail-7' }
const contact = { address, day: 100, mail }
const directory = {
  domain: 'fern.example',
  employees: 0,
  email: address,
  day: 10,
  source: 'filing-15',
}
const company = { day: 100, domain: 'fern.example', directory, mail }
const index = { host: 'fern.example', size: 3, contact: address, asOf: 21, ref: 'index-3' }
const result = {
  status: 'ok',
  provider: 'directory',
  company: { domain: 'fern.example', employees: 0, email: address },
  source: 'filing-15',
  day: 10,
  mail,
}
const a = { tenant: 'A', payment: 'P' }
const b = { tenant: 'B', payment: 'P' }
const payment = { ...a, actorTenant: 'A', authorized: true, settled: true }

const requirements = []
function observe(id, body, expected) {
  requirements.push({
    id,
    kind: 'endpoint',
    method: 'POST',
    path: '/check/' + id,
    body,
    expect: {
      status: 200,
      contentTypeIncludes: 'application/json',
      paths: [{ path: 'observation', equals: expected }],
    },
  })
}
function call(id, op, input, expected, variant = 'base') {
  observe(id, { variant, op, input }, { revision: pins[variant].contract, result: expected })
}

call('monthly-boundary', 'Company.email', contact, { status: 'ok', address, evidence: mail })
call('stale-mail', 'Company.email', { ...contact, day: 101 }, { status: 'stale' })
call(
  'weekly-boundary',
  'Company.email',
  { ...contact, day: 77 },
  { status: 'ok', address, evidence: mail },
  'weekly'
)
call('weekly-stale', 'Company.email', contact, { status: 'stale' }, 'weekly')
call('missing-mail', 'Company.email', { ...contact, mail: null }, { status: 'unknown' })
call(
  'wrong-address',
  'Company.email',
  { ...contact, address: 'other@fern.example' },
  { status: 'conflict' }
)
call(
  'undeliverable',
  'Company.email',
  { ...contact, mail: { ...mail, deliverable: false } },
  { status: 'rejected' }
)
call(
  'invalid-address',
  'Company.email',
  { ...contact, address: 'missing-host' },
  { status: 'invalid' }
)

call('directory-company', 'Company.enrich', company, result)
call(
  'index-company',
  'Company.enrich',
  { ...company, index },
  {
    ...result,
    company: { ...result.company, employees: 3 },
    provider: 'index',
    day: 21,
    source: 'index-3',
  },
  'index'
)
call('no-fallback', 'Company.enrich', company, { status: 'unknown' }, 'index')
call(
  'wrong-domain',
  'Company.enrich',
  { ...company, domain: 'elm.example' },
  { status: 'conflict' }
)
call(
  'missing-source',
  'Company.enrich',
  { ...company, directory: { ...directory, source: null } },
  { status: 'unknown' }
)
call(
  'stale-company',
  'Company.enrich',
  { ...company, directory: { ...directory, day: 9 } },
  { status: 'stale' }
)
call('weekly-company', 'Company.enrich', company, { status: 'stale' }, 'weekly')
call(
  'weekly-fresh',
  'Company.enrich',
  { ...company, mail: { ...mail, day: 93 } },
  { ...result, mail: { ...mail, day: 93 } },
  'weekly'
)

call(
  'malformed-company-mail',
  'Company.enrich',
  { ...company, directory: { ...directory, email: 'wrong' } },
  { status: 'invalid' }
)
call(
  'negative-company-mail',
  'Company.enrich',
  { ...company, mail: { ...mail, deliverable: false } },
  { status: 'rejected' }
)
call(
  'wrong-company-mail',
  'Company.enrich',
  { ...company, mail: { ...mail, address: 'other@fern.example' } },
  { status: 'conflict' }
)

const grant = 'Entitlement.grant'
call('unsettled', grant, { ...payment, settled: false }, { status: 'deny' })
call('foreign-tenant', grant, { ...payment, actorTenant: 'B' }, { status: 'deny' })
observe('after-denials', { readLedger: true }, [])
observe(
  'before-commit',
  { variant: 'base', op: grant, input: payment, fault: 'before-commit' },
  { exit: 75 }
)
observe('after-rollback', { readLedger: true }, [])
observe(
  'lost-reply',
  { variant: 'base', op: grant, input: payment, fault: 'after-commit' },
  { exit: 76 }
)
observe('after-lost-reply', { readLedger: true }, [a])
call('redelivery', grant, payment, { status: 'reuse', receipt: a })
call('revoked', grant, { ...payment, authorized: false }, { status: 'deny' })
call(
  'other-tenant',
  grant,
  { ...payment, ...b, actorTenant: 'B' },
  { status: 'insert', receipt: b }
)
call('third-delivery', grant, payment, { status: 'reuse', receipt: a })
observe('after-retries', { readLedger: true }, [a, b])

const another = { tenant: 'A', payment: 'Q' }
const writers = 6
observe(
  'competing-writers',
  { variant: 'base', op: grant, input: { ...payment, ...another }, writers },
  Array.from({ length: writers }, (_, i) => ({
    revision: pins.base.contract,
    result: { status: i ? 'reuse' : 'insert', receipt: another },
  }))
)
observe('after-race', { readLedger: true }, [a, another, b])

// Finite correspondence check. Keep a second payment and another tenant in
// the database. The sole new permitted insert must be the last transition.
export const transitions = { deny: [], insert: [], reuse: [] }
const before = [a, another, b]
const flags = [false, true]
for (const seen of [true, false]) {
  for (const sameTenant of flags)
    for (const authorized of flags)
      for (const settled of flags) {
        const id = 'transition-' + [seen, sameTenant, authorized, settled].map(Number).join('')
        const receipt = { tenant: 'B', payment: seen ? 'P' : 'Q' }
        const input = { ...receipt, actorTenant: sameTenant ? 'B' : 'A', authorized, settled }
        const status = !sameTenant || !authorized || !settled ? 'deny' : seen ? 'reuse' : 'insert'
        const result = status === 'deny' ? { status } : { status, receipt }
        const after = status === 'insert' ? [...before, receipt] : before
        transitions[status].push(id)
        observe(
          id,
          { variant: 'base', op: grant, input, transition: true },
          {
            before,
            reply: { revision: pins.base.contract, result },
            after,
          }
        )
      }
}

export const target = 'https://implicit.example.test'
export const profile = canonicalJson({
  $type: 'PinnedSpec',
  name: 'implicit',
  version: '1',
  requirements,
})
export const expectedDigest = '3234adf521a71417048ebe12179e681ec5715b56501f1fe5f51bf3a22b7a52bd'
