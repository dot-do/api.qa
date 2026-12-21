// Buyer intent comes from the verifier's release requirements, before the
// implementation chooses a quote, order, receipt or key. No Offer-specific logic.
export function schedule(policy) {
  const primary = [],
    independent = [],
    beforeRevocation = [],
    afterRevocation = []
  for (const terms of policy.required) {
    const event = (name, tenant, localId, via, attempt, changes = {}) => ({
      id: terms.id + '/' + name,
      command: { op: 'buy', tenant, terms, localId, via, attempt, ...changes },
    })
    const direct = terms.provider,
      market = policy.market
    primary.push(
      event('lost', 'T', 'O1', direct, 'P1', { fault: 'after-commit' }),
      event('retry', 'T', 'O1', market, 'P2'),
      event('new', 'T', 'O2', market, 'P2'),
      {
        ...event('conflict', 'T', 'O1', market, 'P3', {
          terms: { ...terms, cents: terms.cents + 1 },
        }),
        error: 'offer terms conflict',
      },
      event('rollback', 'T', 'O3', direct, 'P4', { fault: 'before-commit' }),
      event('recover', 'T', 'O3', market, 'P5')
    )
    independent.push(event('other-tenant', 'U', 'O1', market, 'P1'))
    beforeRevocation.push(event('quote', 'V', 'O1', direct, 'P1', { op: 'quote' }))
    afterRevocation.push({ ...event('revoked', 'V', 'O1', direct, 'P2'), error: 'grant revoked' })
  }
  return [
    ...primary,
    ...independent,
    ...beforeRevocation,
    { id: 'authority/revoke', command: { tenant: 'V', op: 'revoke' } },
    ...afterRevocation,
  ]
}
