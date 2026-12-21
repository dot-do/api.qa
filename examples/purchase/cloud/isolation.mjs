// Supplemental observer for the two Offers. Keep the original timed trial,
// owner, private generator and all baseline expectations byte-for-byte intact.
import { isDeepStrictEqual as same } from 'node:util'
import policy from './requirements.json' with { type: 'json' }
import frozen from './worker.mjs'

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (!['/access', '/leak-matter'].includes(path)) return frozen.fetch(request, env)
    if (request.method !== 'POST' || !request.cf?.colo) return new Response(null, { status: 404 })
    const session = crypto.randomUUID()
    const source = { id: crypto.randomUUID(), title: crypto.randomUUID() }
    const invoke = (command) => env.PRIVATE_TEST.invoke(session, command)
    const audit = () => invoke({ op: 'audit' })
    let checks = 0,
      restarts = 0,
      phase = 'setup'
    const check = (ok) => {
      if (!ok) throw Error('expectation')
      checks++
    }
    async function interrupted(command, previousBoot) {
      let lost = false
      try {
        await invoke(command)
      } catch {
        lost = true
      }
      check(lost)
      const next = await audit()
      check(next.boot !== previousBoot)
      restarts++
      return next
    }
    function finish(ok) {
      return Response.json(
        {
          status: ok ? 'pass' : 'fail',
          revision: env.REVISION,
          observer: env.OBSERVER,
          checks,
          restarts,
          phase,
        },
        { status: ok ? 200 : 422 }
      )
    }
    try {
      const meta = await invoke({ op: 'start', source })
      check(meta.revision === env.REVISION)
      const [lookup, bundle] = policy.required.map((terms) => ({
        op: 'buy',
        terms,
        tenant: 'T',
        via: terms.provider,
        item: source.id,
        localId: 'O1',
        attempt: 'P1',
      }))
      const first = await invoke(lookup)
      check(first.status === 'charge' && same(first.delivery.work, {}))
      const stored = await interrupted({ ...bundle, stop: 'delivery' }, meta.boot)
      check(
        stored.settled.length === 2 && stored.grants.length === 2 && stored.deliveries.length === 2
      )
      const saved = { matter: 'patent-' + source.id, draft: source.title, step: 'confirm' }
      check(same(stored.deliveries[1].result.work, { matters: [saved] }))
      const resume = (command) =>
        invoke({ ...command, op: 'resume', via: policy.market, matter: saved.matter })
      const refused = { refused: true }
      // Establish that this exact matter exists and can be opened first.
      check(same(await resume(bundle), saved))
      phase = 'cross-order'
      const other = await resume(lookup)
      // Negative control substitutes a leak in the observer's view only.
      check(same(path === '/leak-matter' ? saved : other, refused))
      check(same(await resume({ ...bundle, tenant: 'U' }), refused))
      check(same(await resume({ ...bundle, item: crypto.randomUUID() }), refused))
      check(same(await resume(bundle), saved))
      check(same(await audit(), stored))
      phase = 'new-lookup'
      const later = { ...lookup, localId: 'O2', attempt: 'P2', via: policy.market }
      const next = await invoke(later)
      check(
        next.status === 'charge' && next.grant.status === 'insert' && same(next.delivery.work, {})
      )
      const before = await audit()
      check(
        before.settled.length === 3 && before.deliveries.length === 3 && before.grants.length === 3
      )
      check(same(await resume(later), refused))
      check(same(await resume(bundle), saved))
      check(same(await audit(), before))
      phase = 'withdrawn'
      const withdrawn = await interrupted({ op: 'revoke' }, before.boot)
      check(same(withdrawn, { ...before, boot: withdrawn.boot, withdrawals: 1 }))
      check(same(await resume(bundle), refused))
      check(same(await resume(lookup), refused))
      check(same(await audit(), withdrawn))
      phase = 'complete'
      return finish(true)
    } catch {
      return finish(false)
    }
  },
}
