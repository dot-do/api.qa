// Private remote observer. It controls no candidate code or source mappings.
// Responses are a closed set of aggregate measurements, never records or URLs.
import { isDeepStrictEqual as same } from 'node:util'
import { judgeExpect } from './core/expect.js'
import { Unavailable, independentlyRead, corroboratePage, corroborate } from './publisher.mjs'
import policy from './requirements.json' with { type: 'json' }

const levels = [
  'capture',
  'provenance',
  'publisher',
  'pages',
  'lookups',
  'decisions',
  'restart',
  'replay',
  'conflict',
  'replace',
  'stale',
  'race',
  'clear',
  'history',
  'complete',
]
async function verify(name, env) {
  let step = 0,
    checks = 0,
    direct = 0,
    count = 0,
    confirmed = 0,
    resets = 0,
    races = 0
  const check = (ok) => {
    if (!ok) throw Error('check')
    checks++
  }
  const finish = (status) =>
    Response.json(
      {
        status,
        name,
        revision: env.REVISION,
        phase: levels[step],
        checks,
        direct,
        count,
        confirmed,
        resets,
        races,
      },
      { status: status === 'pass' ? 200 : status === 'inconclusive' ? 503 : 422 }
    )
  try {
    const service = env.CONTROL
    const opened = await service.capture(name)
    if (!opened.available) throw new Unavailable()
    check(opened.revision === env.OWNER_REVISION)
    const id = opened.id
    step++
    const original = await service.source(id)
    const { rows, edition } = await independentlyRead(name, original)
    count = rows.length
    check(opened.edition === edition)
    const { operation, compare } = policy.providers[name]
    const [a, b] = rows
    step++
    await corroboratePage(name, rows)
    confirmed = count
    for (const row of [a, b]) {
      await corroborate(name, row)
      direct++
    }
    const base = 'https://' + env.OWNER + '/' + id + '/'
    // All private requests use the same service binding. Only the operator
    // can ask for an interruption after a real commit.
    async function send(path, options = {}) {
      const res = await env.RECORDS.fetch(new URL(path, base).href, options)
      const body = await res.text()
      const ev = { status: res.status, contentType: res.headers.get('content-type'), body }
      return { ev, etag: res.headers.get('etag'), value: body ? JSON.parse(body) : null }
    }
    function expect(observed, status, expected) {
      check(
        judgeExpect(observed.ev, { status, contentTypeIncludes: 'application/json' }).length === 0
      )
      check(same(observed.value, expected))
    }
    function query(path, id) {
      return path + '?' + new URLSearchParams({ id })
    }
    const rowFor = (row) => ({ ...row, edition })
    step++
    let page = await send('records')
    const seen = []
    for (let n = 0; n < Math.ceil(count / policy.page); n++) {
      const batch = rows.slice(n * policy.page, (n + 1) * policy.page)
      const after = seen.length + batch.length < count ? batch.at(-1).id : null
      expect(page, 200, { operation, edition, records: batch.map(rowFor), after })
      check(page.etag === '"' + edition + '"')
      seen.push(...page.value.records.map((r) => r.id))
      if (after !== null) page = await send('records?' + new URLSearchParams({ after }))
    }
    check(
      same(
        seen,
        rows.map((r) => r.id)
      )
    )
    step++
    const lookup = await send(query('lookup', a.id))
    expect(lookup, 200, { record: rowFor(a) })
    expect(await send(query('lookup', b.id)), 200, { record: rowFor(b) })
    // Both IDs and both expected values come from the publisher.
    const compareWith = (row) =>
      judgeExpect(lookup.ev, {
        paths: [
          { path: 'record.id', equals: row.id },
          { path: 'record.' + compare, equals: row[compare] },
          { path: 'record.edition', equals: edition },
        ],
      })
    check(compareWith(a).length === 0 && compareWith(b).length === 2)
    const cached = await send(query('lookup', a.id), { headers: { 'If-None-Match': lookup.etag } })
    check(cached.ev.status === 304 && cached.value === null && cached.etag === lookup.etag)
    step++
    const compareRecord = (value) =>
      send('match', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: a.id, edition, value }),
      })
    expect(await compareRecord(a[compare]), 200, { matches: true })
    expect(await compareRecord(b[compare]), 200, { matches: false })

    // Operation identities are derived from the publisher's actual edition,
    // record and previous version. No fabricated customer, order or payment.
    const selection = (version, row) => ({ version, edition, record: row ? rowFor(row) : null })
    const mutation = (record, condition, identity) => ({
      method: record ? 'PUT' : 'DELETE',
      headers: {
        'content-type': 'application/json',
        'Idempotency-Key': identity,
        ...(condition ? { 'If-Match': condition } : { 'If-None-Match': '*' }),
      },
      ...(record ? { body: JSON.stringify({ id: record.id, edition }) } : {}),
    })
    const key = async (...args) => {
      const bytes = new TextEncoder().encode(JSON.stringify([edition, ...args]))
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
        n.toString(16).padStart(2, '0')
      ).join('')
    }
    const saveKey = await key(a.id)
    const save = mutation(a, null, saveKey)
    const before = await service.inspect(id)
    check(before.commits.length === 0)
    expect(await send('selection'), 404, { error: 'empty' })
    step++
    let lost = false
    try {
      await service.interrupt(id, save)
    } catch {
      lost = true
    }
    check(lost)
    const first = await service.inspect(id)
    check(first.boot !== before.boot && same(first.commits, [selection(1, a)]))
    resets++
    const readA = await send('selection')
    expect(readA, 200, selection(1, a))
    check(readA.etag === '"1"')
    step++
    const replayA = await send('selection', save)
    expect(replayA, 200, selection(1, a))
    check(replayA.etag === readA.etag && same((await service.inspect(id)).commits, first.commits))
    step++
    expect(await send('selection', mutation(b, null, saveKey)), 409, { error: 'conflict' })
    check(same((await service.inspect(id)).commits, first.commits))
    step++
    const replace = mutation(b, readA.etag, await key(b.id, readA.etag))
    const readB = await send('selection', replace)
    expect(readB, 200, selection(2, b))
    check(readB.etag === '"2"')
    // A genuine earlier response is a useful negative control for a stale
    // read. The exact same judge must accept the current response.
    const latest = await send('selection')
    const current = (response) =>
      judgeExpect(response.ev, {
        paths: [
          { path: 'version', equals: 2 },
          { path: 'record.id', equals: b.id },
        ],
      })
    check(current(readA).length === 2 && current(latest).length === 0)
    expect(latest, 200, selection(2, b))
    expect(await send('selection', save), 200, selection(1, a))
    expect(await send('selection'), 200, selection(2, b))
    step++
    const stale = mutation(a, readA.etag, await key(a.id, readA.etag))
    expect(await send('selection', stale), 412, { error: 'stale' })
    check(same((await service.inspect(id)).commits, [selection(1, a), selection(2, b)]))
    expect(await send('selection'), 200, selection(2, b))
    step++
    // Two independent selections use the same observed version. Neither
    // arrival order is privileged. The other edit must lose its precondition.
    const candidates = [a, b]
    const attempts = await Promise.all(
      candidates.map(async (row) => mutation(row, readB.etag, await key(row.id, readB.etag)))
    )
    const outcomes = await Promise.all(attempts.map((options) => send('selection', options)))
    const winner = outcomes.findIndex((o) => o.ev.status === 200)
    check(winner >= 0)
    const chosen = selection(3, candidates[winner])
    expect(outcomes[winner], 200, chosen)
    expect(outcomes[1 - winner], 412, { error: 'stale' })
    check(outcomes[winner].etag === '"3"')
    expect(await send('selection'), 200, chosen)
    expect(await send('selection', attempts[winner]), 200, chosen)
    expect(await send('selection', attempts[1 - winner]), 412, { error: 'stale' })
    check(same((await service.inspect(id)).commits, [selection(1, a), selection(2, b), chosen]))
    races++
    step++
    const tag = outcomes[winner].etag
    const clear = mutation(null, tag, await key(tag))
    expect(await send('selection', clear), 200, selection(4, null))
    expect(await send('selection', clear), 200, selection(4, null))
    expect(await send('selection', replace), 200, selection(2, b))
    expect(await send('selection'), 404, { error: 'empty' })
    step++
    check(
      same((await service.inspect(id)).commits, [
        selection(1, a),
        selection(2, b),
        chosen,
        selection(4, null),
      ])
    )
    const after = await independentlyRead(name, await service.source(id))
    check(after.edition === edition && same(after.rows, rows))
    step++
    return finish('pass')
  } catch (e) {
    return finish(e instanceof Unavailable ? 'inconclusive' : 'fail')
  }
}

export default {
  async fetch(request, env) {
    const match = /^\/check\/([a-z]+)$/.exec(new URL(request.url).pathname)
    if (
      request.method !== 'POST' ||
      !request.cf?.colo ||
      !match ||
      !Object.hasOwn(policy.providers, match[1])
    )
      return new Response(null, { status: 404 })
    return verify(match[1], env)
  },
}
