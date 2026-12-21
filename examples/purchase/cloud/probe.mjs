// Remote-only verifier. Both the generated input and every buyer result
// stay in Cloudflare. Return only the bounded fields below.
import { isDeepStrictEqual as same } from 'node:util'
import policy from './requirements.json' with { type: 'json' }

import { batch } from './batch.mjs'

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (request.method !== 'POST' || !request.cf?.colo) return new Response(null, { status: 404 })
    const trial = /^\/batch\/(baseline|expanded)\/([0-9])$/.exec(path)
    if (trial) return batch(env, trial[1], Number(trial[2]))
    if (!['/run', '/omit-matter'].includes(path)) return new Response(null, { status: 404 })
    const session = crypto.randomUUID()
    const source = { id: crypto.randomUUID(), title: crypto.randomUUID() }
    const call = (cmd) => env.PRIVATE_TEST.invoke(session, cmd)
    let phase = 'start',
      checks = 0,
      restarts = 0
    const check = (ok) => {
      if (!ok) throw Error('expectation')
      checks++
    }
    const expectLost = async (cmd) => {
      let lost = false
      try {
        await call(cmd)
      } catch {
        lost = true
      }
      check(lost)
    }
    const audit = () => call({ op: 'audit' })
    try {
      const meta = await call({ op: 'start', source })
      check(meta.revision === env.REVISION)
      let boot = meta.boot
      const changed = (record) => {
        check(record.boot !== boot)
        boot = record.boot
        restarts++
      }
      const required = policy.required
      check(required.length === 2)
      const receipts = []
      for (const [index, terms] of required.entries()) {
        phase = 'purchase-' + index
        const buy = {
          op: 'buy',
          tenant: 'T',
          terms,
          localId: 'O1',
          attempt: 'P1',
          via: terms.provider,
          item: source.id,
        }
        const relay = { ...buy, via: policy.market, attempt: 'P2' }
        await expectLost({ ...buy, stop: 'grant' })
        phase = 'grant-' + index
        const first = await audit()
        changed(first)
        check(first.settled.length === index + 1 && first.grants.length === index + 1)
        check(first.deliveries.length === index)
        const paid = first.settled[index]
        check(paid.charge.cents === terms.cents && paid.charge.channel === terms.provider)
        check(paid.receipt.provider === terms.provider && paid.receipt.seller === terms.seller)
        check(paid.receipt.request === JSON.stringify(['T', terms.issuer, 'O1']))
        check(paid.receipt.order === paid.release && paid.release === paid.reservation.order)
        check(first.grants.some((row) => row.tenant === 'T' && row.payment === terms.issuer + 'O1'))
        receipts.push(paid.receipt)
        phase = 'recovery-' + index
        await expectLost({ ...relay, stop: 'delivery' })
        const second = await audit()
        changed(second)
        check(same(second.settled, first.settled) && same(second.grants, first.grants))
        check(second.deliveries.length === index + 1)
        const reply = await call({ ...relay, attempt: 'P3' })
        check(reply.status === 'recover' && reply.grant.status === 'reuse')
        check(same(reply.receipt, paid.receipt))
        phase = 'fulfillment-' + index
        const data = reply.delivery
        check(same(data, second.deliveries[index].result))
        check(data.order === paid.receipt.order)
        check(same(data.access, { purchase: paid.receipt.request, rights: terms.rights }))
        check(same(data.result.patent, { ...source, edition: 'patents-1' }))
        const saved = { matter: 'patent-' + source.id, draft: source.title, step: 'confirm' }
        if (terms.id === 'bundle') {
          // Control after comparing the reply with storage. Simulate a missing
          // saved record even when payment, grant and returned draft all agree.
          const work = path === '/omit-matter' ? { matters: [] } : data.work
          check(same(work, { matters: [saved] }))
          check(same(data.result, { patent: { ...source, edition: 'patents-1' }, matter: saved }))
          const resumed = await call({ ...relay, op: 'resume', matter: saved.matter })
          check(same(resumed, saved))
        } else {
          check(same(data.work, {}))
          check(same(data.result, { patent: { ...source, edition: 'patents-1' } }))
          check((await call({ ...relay, op: 'resume', matter: saved.matter })).refused === true)
        }
        phase = 'refusal-' + index
        for (const change of [
          { terms: { ...terms, cents: terms.cents + 1 } },
          { terms: { ...terms, rights: ['review'] } },
          { tenant: 'U' },
          { item: crypto.randomUUID() },
        ])
          check((await call({ ...relay, ...change })).refused === true)
      }
      phase = 'separate-order'
      check(receipts[0].id !== receipts[1].id)
      const more = {
        op: 'buy',
        tenant: 'T',
        terms: required[0],
        localId: 'O2',
        attempt: 'P4',
        via: policy.market,
        item: source.id,
      }
      const distinct = await call(more)
      check(distinct.status === 'charge' && distinct.grant.status === 'insert')
      check(!receipts.some((r) => r.id === distinct.receipt.id))
      check(distinct.delivery.order === distinct.receipt.order)
      check(
        same(distinct.delivery.access, {
          purchase: JSON.stringify(['T', 'A', 'O2']),
          rights: required[0].rights,
        })
      )
      check(same(distinct.delivery.result, { patent: { ...source, edition: 'patents-1' } }))
      check(same(distinct.delivery.work, {}))
      phase = 'revocation'
      const next = { ...more, localId: 'O3' }
      check(!!(await call({ ...next, op: 'quote' })).id)
      await expectLost({ op: 'revoke' })
      const revoked = await audit()
      changed(revoked)
      check((await call(next)).refused === true)
      check((await call(more)).refused === true)
      const last = await audit()
      check(same(last, revoked))
      check(last.settled.length === 3 && last.grants.length === 3 && last.deliveries.length === 3)
      check(last.settled.reduce((n, row) => n + row.charge.cents, 0) === 125)
      check(last.settled.every((row) => row.release === row.reservation.order))
      check(last.attempts === 7 && last.withdrawals === 1)
      check(same(last.deliveries[2].result, distinct.delivery))
      check(
        same(
          last.grants.map((g) => g.payment),
          ['AO1', 'AO2', 'BO1']
        )
      )
      return Response.json({
        status: 'pass',
        revision: env.REVISION,
        checks,
        restarts,
        orders: last.settled.length,
        simulatedCents: 125,
        grants: last.grants.length,
        deliveries: last.deliveries.length,
        savedMatters: 1,
      })
    } catch {
      return Response.json({ status: 'fail', phase, checks, restarts }, { status: 422 })
    }
  },
}
