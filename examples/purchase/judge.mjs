import assert from 'node:assert/strict'
import { schedule } from './schedule.mjs'

class Missing extends Error {}
const collections = [
  'orders',
  'charges',
  'receipts',
  'reservations',
  'releases',
  'bindings',
  'holds',
  'handoffs',
  'quotes',
]
function required(value, name) {
  if (value == null) throw new Missing('Missing ' + name)
  return value
}

function checkQuote(history, cmd, state, purchase, policy) {
  const { terms, tenant, via } = cmd
  const quote = required(history.quotes.at(-1), 'accepted quote')
  const { id, grant } = quote
  assert.ok(
    typeof id === 'string' && id.length && !state.quoteIds.has(id),
    'Missing or reused quote'
  )
  assert.ok(typeof grant === 'string' && grant.length, 'Missing authorization reference')
  state.grant ??= grant
  const accepted = {
    channel: via,
    tenant,
    buyer: 'buyer-' + tenant,
    agent: 'agent-' + tenant,
    grant: state.grant,
    request: purchase,
    offer: {
      ...terms,
      operation: 'access',
      job: 'access',
      resale: true,
      source: terms.provider,
      publication: policy.required.findIndex((r) => r.id === terms.id) + 1,
      version: 1,
      release: policy.release,
      capabilities: ['grant-request@1'],
    },
  }
  assert.deepEqual(quote, { id, ...accepted, expires: 5 }, 'Wrong quote or authorization')
  state.quoteIds.add(id)
  state.quotes.set(purchase, { id, accepted })
}

function checkOrder(history, state, purchase) {
  const { orders, charges, receipts, reservations, releases } = history
  const o = required(orders.at(-1), 'order')
  const receipt = required(receipts.at(-1), 'receipt')
  const { order } = o
  for (const [set, value] of [
    [state.orders, order],
    [state.receipts, receipt.id],
  ]) {
    assert.ok(
      typeof value === 'string' && value.length && !set.has(value),
      'Missing or reused checkout ID'
    )
    set.add(value)
  }
  const { id: quote, accepted } = state.quotes.get(purchase)
  const { channel, offer: terms } = accepted
  const link = {
    order,
    channel,
    source: terms.provider,
    provider: terms.provider,
    seller: terms.seller,
  }
  const common = { ...link, ...accepted }
  assert.deepEqual(o, common, 'Order changed the accepted terms')
  assert.deepEqual(
    receipt,
    { ...common, id: receipt.id, quote, cents: terms.cents },
    'Receipt mismatch'
  )
  assert.deepEqual(charges.at(-1), { ...link, cents: terms.cents }, 'Charge mismatch')
  assert.deepEqual(
    reservations.at(-1),
    { ...link, grant: o.grant, amount: terms.cents },
    'Reservation mismatch'
  )
  assert.equal(releases.at(-1), order, 'Wrong reservation released')
  return { purchase, order, receipt: receipt.id }
}

// Reconstruct each prefix from independent buyer requests. A checkout-generated
// receipt, payment key or attempt ID must never be the definition of a purchase.
export function inspect(observations, policy) {
  const steps = schedule(policy)
  const states = new Map()
  const granted = new Map()
  let checked = 0,
    current = ''
  try {
    required(observations, 'observations')
    assert.ok(
      Array.isArray(observations) && observations.length <= steps.length,
      'Unexpected observations'
    )
    for (const [index, { id, command, error }] of steps.entries()) {
      current = id
      const event = required(observations[index], 'observation')
      assert.equal(event.id, id, 'Unexpected or reordered observation')
      const reply = required(event.reply, 'reply')
      const history = required(event.history, 'checkout history')
      const { op, tenant, terms, localId, via, attempt, fault } = command
      if (!states.has(tenant))
        states.set(tenant, {
          accepted: new Map(),
          orders: new Set(),
          receipts: new Set(),
          quotes: new Map(),
          quoteIds: new Set(),
          bindings: [],
          handoffs: [],
          previous: {},
        })
      const state = states.get(tenant)
      for (const name of collections) {
        const rows = required(history[name], name)
        assert.ok(Array.isArray(rows), 'Invalid ' + name)
        const previous = state.previous[name] ?? []
        assert.deepEqual(rows.slice(0, previous.length), previous, 'Rewritten ' + name)
      }
      const purchase = terms && JSON.stringify([tenant, terms.issuer, localId])
      if (terms && !error && !state.quotes.has(purchase))
        checkQuote(history, command, state, purchase, policy)
      assert.equal(history.quotes.length, state.quotes.size, 'Unexpected quote count')
      if (error) assert.deepEqual(reply, { error }, 'Expected refusal')
      else if (op === 'revoke') assert.deepEqual(reply, { result: { revoked: true } })
      else if (op === 'quote') {
        assert.deepEqual(
          reply,
          { result: { purchase, quote: state.quotes.get(purchase).id } },
          'Wrong purchase accepted'
        )
      } else {
        if (!state.accepted.has(purchase))
          state.accepted.set(purchase, checkOrder(history, state, purchase))
        const ref = state.accepted.get(purchase)
        const key = { tenant, payment: terms.issuer + localId }
        state.bindings.push({ ...ref, attempt, via, key })
        const status = granted.has(purchase) ? 'reuse' : 'insert'
        if (fault !== 'before-commit') granted.set(purchase, key)
        if (!fault && !state.handoffs.some((row) => row.order === ref.order))
          state.handoffs.push({ order: ref.order, provider: terms.provider })
        const result = fault
          ? { exit: fault === 'before-commit' ? 75 : 76 }
          : { ...ref, rights: terms.rights, grant: { status, receipt: key } }
        assert.deepEqual(reply, { result }, 'Unexpected grant, key, rights or interruption')
      }
      for (const key of ['orders', 'charges', 'receipts', 'reservations', 'releases'])
        assert.equal(history[key].length, state.accepted.size, 'Unexpected count of ' + key)
      assert.deepEqual(history.holds, [], 'Hold left outstanding')
      assert.deepEqual(history.handoffs, state.handoffs, 'Premature or duplicate access handoff')
      assert.deepEqual(
        history.bindings,
        state.bindings,
        'Grant key diverged from the accepted purchase'
      )
      const rows = Array.from(granted.values()).sort(
        (a, b) => a.tenant.localeCompare(b.tenant) || a.payment.localeCompare(b.payment)
      )
      assert.deepEqual(
        required(event.grants, 'grant read'),
        rows,
        'Independent grant read disagrees'
      )
      state.previous = history
      checked++
    }
    const count = (field) =>
      Array.from(states.values()).reduce((sum, s) => sum + s.previous[field].length, 0)
    return {
      status: 'pass',
      checked,
      orders: count('orders'),
      charges: count('charges'),
      grants: granted.size,
      handoffs: count('handoffs'),
      offers: policy.required.map((o) => o.id),
    }
  } catch (cause) {
    if (!(cause instanceof Missing) && !(cause instanceof assert.AssertionError)) throw cause
    return {
      status: cause instanceof Missing ? 'inconclusive' : 'fail',
      checked,
      at: current,
      reason: cause.message,
    }
  }
}
