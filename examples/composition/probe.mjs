// Remote observer. Publisher records, workspace identifiers, grants and SQL
// evidence stay inside Cloudflare. The caller receives only closed aggregates.
import { isDeepStrictEqual as same } from 'node:util'
import { judgeExpect } from './core/expect.js'
import { independentlyRead, corroboratePage, corroborate, Unavailable } from './publisher.mjs'
import profile from './profile.json' with { type: 'json' }

const encoder = new TextEncoder()
async function keyOf(...values) {
  const bytes = encoder.encode(JSON.stringify(values))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0')
  ).join('')
}

// A real public identifier outside this capture provides the missing-row case.
async function outside(name, rows) {
  const url =
    name === 'npm'
      ? 'https://registry.npmjs.org/typescript/latest'
      : 'https://api.gleif.org/api/v1/lei-records?page%5Bsize%5D=1&filter%5Bentity.legalAddress.country%5D=GB'
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    })
    if (res.status !== 200 || !res.body) throw new Unavailable()
    const reader = res.body.getReader()
    const chunks = []
    let n = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        n += value.byteLength
        if (n > 880000) throw new Unavailable()
        chunks.push(value)
      }
    } finally {
      await reader.cancel()
    }
    const obj = JSON.parse(await new Blob(chunks).text())
    const id = name === 'npm' ? obj._id : obj.data[0].id
    if (
      typeof id !== 'string' ||
      !id ||
      rows.some((r) => r.id === id) ||
      (name === 'npm'
        ? obj.name !== 'typescript' || id !== 'typescript@' + obj.version
        : obj.data[0].attributes.lei !== id ||
          obj.data[0].attributes.entity.legalAddress.country !== 'GB')
    )
      throw new Unavailable()
    return id
  } catch {
    throw new Unavailable()
  }
}

function compareAudit(audit, expected) {
  if (!audit) return 'inconclusive'
  return same(audit.commits, expected) ? 'pass' : 'fail'
}
async function observe(env) {
  const name = env.SOURCE
  const identity = { provider: name, build: env.BUILD, program: env.PROGRAM, version: env.TARGET }
  const trace = []
  let opened,
    withdrawn = false,
    at = 0
  let phase = 'authority',
    checks = 0,
    confirmed = 0,
    details = 0,
    restarts = 0,
    races = 0,
    commits = 0,
    rejected = 0
  const counts = profile.checks.map(() => 0)
  const check = (ok) => {
    if (!ok) throw Error('assertion')
    checks++
    counts[profile.checks.indexOf(phase)]++
  }
  const finish = (status) =>
    Response.json(
      {
        status,
        name,
        phase,
        subject: env.SUBJECT,
        version: env.TARGET,
        at,
        checks,
        counts,
        confirmed,
        details,
        restarts,
        races,
        commits,
        rejected,
      },
      {
        status: status === 'pass' ? 200 : status === 'inconclusive' ? 503 : 422,
        headers: { 'cache-control': 'no-store' },
      }
    )
  try {
    opened = await env.CONTROL.open()
    if (!opened.available) throw new Unavailable()
    check(same(opened.identity, identity))
    const { id, grant } = opened
    async function audit(expected, active = 1, armed = 0, binding = env.AUDIT) {
      let a
      try {
        a = await binding?.inspect(id)
      } catch {
        throw new Unavailable()
      }
      const state = compareAudit(a, expected)
      if (state === 'inconclusive') throw new Unavailable()
      check(
        state === 'pass' && a.active === active && a.armed === armed && same(a.identity, identity)
      )
      trace.push({ phase, audit: a })
      return a
    }
    const before = await audit([])
    phase = 'provenance'
    const raw = await env.AUDIT.originals(id)
    const { rows, edition } = await independentlyRead(name, raw)
    check(opened.edition === edition)
    await corroboratePage(name, rows)
    confirmed = rows.length
    const [a, b] = rows
    for (const row of [a, b]) {
      await corroborate(name, row)
      details++
    }
    const other = await outside(name, rows)
    const base = 'https://' + env.OWNER + '/' + id + '/'
    async function send({ path = 'selection', method = 'GET', headers = {}, body, evidence } = {}) {
      let res
      const step = {
        phase,
        path,
        method,
        key: evidence?.key ?? null,
        intent: evidence?.intent ?? null,
      }
      trace.push(step)
      try {
        res = await env.SERVICE.fetch(base + path, {
          method,
          headers: { ...headers, 'X-Workspace-Grant': grant },
          body,
        })
      } catch {
        step.interrupted = true
        return { interrupted: true }
      }
      step.status = res.status
      if (res.status >= 500) {
        await res.body?.cancel()
        step.interrupted = true
        return { interrupted: true }
      }
      const text = await res.text()
      const value = JSON.parse(text)
      const effect = res.headers.get('x-effect')
      Object.assign(step, { effect, value })
      return {
        status: res.status,
        contentType: res.headers.get('content-type'),
        body: text,
        value,
        tag: res.headers.get('etag'),
        effect,
        build: res.headers.get('x-build'),
        version: res.headers.get('x-version'),
        program: res.headers.get('x-program'),
      }
    }
    function matches(observed, status, expected, effect) {
      return (
        !observed.interrupted &&
        observed.build === identity.build &&
        observed.version === identity.version &&
        observed.program === identity.program &&
        observed.effect === effect &&
        judgeExpect(observed, { status, contentTypeIncludes: 'application/json' }).length === 0 &&
        same(observed.value, expected) &&
        observed.tag === (expected.version === undefined ? null : '"' + expected.version + '"')
      )
    }
    const expect = (res, status, body, effect = 'reject') =>
      check(matches(res, status, body, effect))
    const rowFor = (row) => ({ ...row, edition })
    const receipt = (version, row) => ({ version, edition, record: row ? rowFor(row) : null })
    const command = async (row, expected, key, source = edition) => {
      const operationKey = key ?? (await keyOf(id, source, expected, row?.id ?? null))
      const headers = {
        'Idempotency-Key': operationKey,
        'X-Edition': source,
        ...(expected ? { 'If-Match': '"' + expected + '"' } : { 'If-None-Match': '*' }),
      }
      if (row) headers['Content-Type'] = 'application/json'
      return {
        method: row ? 'PUT' : 'DELETE',
        headers,
        body: row ? JSON.stringify({ id: row.id }) : undefined,
        evidence: {
          key: operationKey,
          intent: [expected, source, row?.id ?? null],
          version: expected + 1,
          reply: receipt(expected + 1, row),
        },
      }
    }
    phase = 'lookup'
    for (const row of [a, b]) {
      const path = 'lookup?' + new URLSearchParams({ id: row.id })
      expect(await send({ path }), 200, { record: rowFor(row) }, 'read')
    }
    expect(await send(), 404, { error: 'empty' })
    const save = await command(a, 0)
    // A body hash is authentic but cannot stand in for the combined edition.
    check(raw[0].sha256 !== edition)
    expect(await send(await command(a, 0, save.evidence.key, raw[0].sha256)), 412, {
      error: 'stale',
    })
    expect(await send(await command({ id: other }, 0, save.evidence.key)), 404, {
      error: 'not found',
    })
    await audit([])

    phase = 'lostReply'
    await env.CONTROL.arm(id)
    const armed = await audit([], 1, 1)
    check(armed.boot === before.boot)
    check((await send(save)).interrupted === true)
    const journal = [save.evidence]
    const restarted = await audit(journal)
    check(restarted.boot !== armed.boot)
    restarts++
    const readA = await send()
    expect(readA, 200, receipt(1, a), 'read')
    phase = 'laterSelection'
    const replace = await command(b, readA.value.version)
    const responseB = await send(replace)
    expect(responseB, 200, receipt(2, b), 'append')
    journal.push(replace.evidence)
    await audit(journal)
    phase = 'firstRetry'
    // Deliberately the first retry. The original caller never saw its reply.
    const recovered = await send(save)
    expect(recovered, 200, receipt(1, a), 'reply')
    expect(await send(), 200, receipt(2, b), 'read')
    await audit(journal)
    phase = 'conflict'
    expect(await send(await command(b, 0, save.evidence.key)), 409, { error: 'conflict' })
    expect(await send(await command(b, 2, save.evidence.key)), 409, { error: 'conflict' })
    expect(await send(await command(a, 2, save.evidence.key)), 409, { error: 'conflict' })
    phase = 'stale'
    expect(await send(await command(a, 1)), 412, { error: 'stale' })
    await audit(journal)
    phase = 'race'
    const attempts = await Promise.all([command(a, 2), command(b, 2)])
    const results = await Promise.all(attempts.map(send))
    const winner = results.findIndex((x) => x.status === 200)
    check(winner >= 0)
    const selected = attempts[winner].evidence
    expect(results[winner], 200, selected.reply, 'append')
    expect(results[1 - winner], 412, { error: 'stale' })
    expect(await send(attempts[winner]), 200, selected.reply, 'reply')
    expect(await send(attempts[1 - winner]), 412, { error: 'stale' })
    expect(await send(), 200, selected.reply, 'read')
    journal.push(selected)
    await audit(journal)
    races++
    phase = 'clear'
    const clear = await command(null, 3)
    expect(await send(clear), 200, receipt(4, null), 'append')
    journal.push(clear.evidence)
    expect(await send(clear), 200, receipt(4, null), 'reply')
    expect(await send(save), 200, receipt(1, a), 'reply')
    expect(await send(), 404, { error: 'empty' })
    await audit(journal)
    phase = 'withdraw'
    await env.CONTROL.withdraw(id)
    withdrawn = true
    expect(await send(save), 403, { error: 'denied' })
    expect(await send(), 403, { error: 'denied' })
    expect(await send(await command(b, 4)), 403, { error: 'denied' })
    phase = 'audit'
    const final = await audit(journal, 0)
    commits = final.commits.length
    const last = await independentlyRead(name, await env.AUDIT.originals(id))
    check(last.edition === edition && same(rows, last.rows))
    phase = 'controls'
    // Compare actual payloads independently of their different effect headers.
    check(
      matches(recovered, 200, save.evidence.reply, 'reply') &&
        !matches(responseB, 200, save.evidence.reply, 'append') &&
        !same(responseB.value, save.evidence.reply)
    )
    rejected++
    let missing = false
    try {
      await audit(journal, 0, 0, null)
    } catch (e) {
      missing = e instanceof Unavailable
    }
    check(missing)
    rejected++
    check(compareAudit(final, journal.slice(0, 2)) === 'fail')
    rejected++
    at = Date.now()
    const evidence = { identity, edition, at, subject: env.SUBJECT, trace }
    await env.CONTROL.seal(id, evidence)
    check(same(await env.AUDIT.evidence(id), evidence))
    if (!same(counts, profile.checksByPhase) || confirmed !== profile.providers[name].records)
      throw Error('missing coverage')
    phase = 'complete'
    return finish('pass')
  } catch (error) {
    return finish(error instanceof Unavailable ? 'inconclusive' : 'fail')
  } finally {
    if (opened?.id && !withdrawn) await env.CONTROL.withdraw(opened.id)
  }
}

export default {
  async fetch(req, env) {
    if (
      req.method !== 'POST' ||
      !req.cf?.colo ||
      new URL(req.url).pathname !== '/observe' ||
      req.headers.get('If-Match') !== '"' + env.SUBJECT + '"' ||
      !Object.hasOwn(profile.providers, env.SOURCE)
    )
      return new Response(null, { status: 404 })
    return observe(env)
  },
}
