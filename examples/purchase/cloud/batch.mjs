// The private generator and all expected results stay inside the remote probe.
// No case, ID, result, exception text or record crosses the HTTP boundary.
import { isDeepStrictEqual as same } from 'node:util'
import { cases } from './cases.mjs'

export async function batch(env, mode, index) {
  const session = crypto.randomUUID()
  const call = (cmd) => env.PRIVATE_TEST.invoke(session, cmd)
  const audit = () => call({ op: 'audit' })
  let phase = 'briefs',
    category,
    checks = 0
  const outcomes = { refusal: false, result: false, retry: false, distinct: false }
  const response = (status, code = 200) =>
    Response.json(
      {
        revision: env.REVISION,
        mode,
        index,
        category,
        status,
        phase,
        checks,
        ...outcomes,
      },
      { status: code }
    )
  const check = (ok) => {
    if (!ok) throw Error('expectation')
    checks++
  }
  try {
    const jobs = cases()
    check(jobs.length === 10 && new Set(jobs.map((job) => job.id)).size === 10)
    const { id, input, expected, rejected } = jobs[index]
    check(
      [input, expected, rejected].every((x) => x && typeof x === 'object' && !Array.isArray(x)) &&
        !same(input, rejected)
    )
    phase = 'catalog'
    const args = { id, mode }
    const meta = await call({ ...args, op: 'job-start' })
    check(meta.revision === env.REVISION)
    category = meta.category
    check(['A', 'B', 'C'].includes(category))
    if (!meta.supported) {
      check(category === 'C' || (category === 'B' && mode === 'baseline'))
      return response('unsupported')
    }
    check(category === 'A' || (mode === 'expanded' && category === 'B'))
    const buy = { ...args, op: 'job', input, via: id + '-test', localId: 'O1', attempt: 'P1' }
    const relay = { ...buy, via: 'Market', attempt: 'P2' }
    phase = 'refusal'
    check(same(await call({ ...buy, input: rejected }), { refused: 'input' }))
    const before = await audit()
    check(
      before.accepted === 0 &&
        before.attempts === 0 &&
        before.settled.length === 0 &&
        before.grants.length === 0 &&
        before.deliveries.length === 0
    )
    outcomes.refusal = true
    phase = 'lost-reply'
    let lost = false
    try {
      await call({ ...buy, stop: 'delivery' })
    } catch {
      lost = true
    }
    check(lost)
    const paid = await audit()
    check(paid.boot !== before.boot)
    function verify(record, n) {
      check(
        record.accepted === n &&
          record.settled.length === n &&
          record.grants.length === n &&
          record.deliveries.length === n &&
          record.withdrawals === 0
      )
      const order = 'O' + n
      const purchase = JSON.stringify(['T', 'A', order])
      const { receipt, charge, reservation, release } = record.settled[n - 1]
      const { handoff, result: delivery } = record.deliveries[n - 1]
      check(
        receipt.request === purchase &&
          receipt.offer.id === id &&
          receipt.cents === 25 &&
          receipt.seller === id + '-seller' &&
          receipt.provider === buy.via &&
          receipt.channel === (n === 1 ? buy.via : relay.via) &&
          receipt.offer.release === env.REVISION
      )
      check(
        charge.order === receipt.order &&
          charge.cents === 25 &&
          reservation.amount === 25 &&
          reservation.order === receipt.order &&
          release === receipt.order
      )
      check(same(record.grants[n - 1], { tenant: 'T', payment: 'A' + order }))
      check(
        handoff.order === receipt.order &&
          delivery.order === receipt.order &&
          same(delivery.access, { purchase, rights: ['result'] })
      )
      check(same(delivery.result, expected))
      return { receipt, delivery }
    }
    phase = 'result'
    const original = verify(paid, 1)
    check(paid.attempts === 1)
    outcomes.result = true
    phase = 'conflict'
    check(
      same(await call({ ...relay, input: { ...input, __newInput: true } }), { refused: 'identity' })
    )
    check(same(paid, await audit()))
    phase = 'retry'
    const retry = await call(relay)
    check(
      retry.status === 'recover' &&
        retry.grant.status === 'reuse' &&
        same(retry.receipt, original.receipt) &&
        same(retry.delivery, original.delivery)
    )
    const again = await audit()
    check(same(again, { ...paid, attempts: 2 }))
    outcomes.retry = true
    phase = 'distinct'
    const second = await call({ ...relay, localId: 'O2', attempt: 'P3' })
    const last = await audit()
    const fresh = verify(last, 2)
    check(
      second.status === 'charge' &&
        second.grant.status === 'insert' &&
        second.receipt.id !== original.receipt.id &&
        second.receipt.order !== original.receipt.order &&
        same(second.receipt, fresh.receipt) &&
        same(second.delivery, fresh.delivery)
    )
    check(
      last.attempts === 3 &&
        same(last.settled[0], paid.settled[0]) &&
        same(last.deliveries[0], paid.deliveries[0])
    )
    outcomes.distinct = true
    phase = 'complete'
    return response('pass')
  } catch {
    return response('fail', 422)
  }
}
