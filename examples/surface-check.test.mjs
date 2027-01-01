import assert from 'node:assert/strict'
import test from 'node:test'
import { verifySurfaces } from './surface-check.mjs'
import { listingEvaluation } from './surface-listings.mjs'

const policy = {
  repositoryId: 42, path: 'fixtures/homes.mdx',
  preview: { baseUrl: 'https://pr-1.homes.test/api/v1', revision: 'a'.repeat(40) },
  production: { baseUrl: 'https://homes.test', revision: 'b'.repeat(40) },
}
const profileSha256 = '411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd'
const resolveSurface = key => ({ ...key, deployment: key.surface + '-1', source: key.surface === 'preview' ? '@warn' : '' })
const transport = async () => Response.json({})
async function evaluate({ subject, fetcher }) {
  const response = await fetcher(subject.baseUrl + '/status')
  return { status: response.ok ? 'pass' : 'fail' }
}
const run = options => verifySurfaces({ policy, resolveSurface, transport, evaluate, ...options })

// Synthetic MDXE parser output. Do not infer a price from the target.
function compileGherkin(source, { uri }) {
  return { uri, cases: [{
    name: 'Correction', line: 7, tags: ['@vocabulary(listings:1)', ...source.split(' ').filter(Boolean)],
    steps: [
      ['given', 'the homes API serves the update snapshot'],
      ['when', 'I look up "demo-mls:701"'],
      ['then', 'HTTP returns 200 with that ID and price 319000'],
      ['then', 'HTTP returns 404 for "demo-board:702" from another source'],
      ['then', 'MCP returns the same fields'],
    ].map(([phase, text], i) => ({ phase, text, line: 8 + i })),
  }] }
}
const listings = listingEvaluation({ profile: 'homes-update', profileSha256, compileGherkin })

test('the same approved claims catch a proposed warning and stale price on only one host', async () => {
  const { preview, production } = await run({
    evaluate: listings,
    async transport(url, init) {
      const row = { id: 'demo-mls:701', listPrice: url.startsWith(policy.preview.baseUrl) ? 325000 : 319000 }
      if (init.method === 'POST') {
        const { id } = JSON.parse(init.body)
        return Response.json({ jsonrpc: '2.0', id, result: { structuredContent: row } })
      }
      return url.endsWith('demo-mls%3A701') ? Response.json(row) : new Response(null, { status: 404 })
    },
  })
  assert.equal(preview.status, 'fail')
  assert.equal(preview.evidence.policyStatus, 'fail')
  assert.deepEqual(preview.evidence.failed, ['homes-update/listing', 'homes-update/mcp'])
  assert.equal(production.status, 'pass')
  assert.deepEqual(production.evidence.replay.claims, preview.evidence.replay.claims)
  for (const result of [preview, production]) {
    const { subject, exchanges } = result
    const expected = policy[subject.surface]
    assert.equal(subject.hostname, new URL(expected.baseUrl).hostname)
    assert.equal(subject.revision, expected.revision)
    assert.equal(result.evidence.profileSha256, profileSha256)
    assert.equal(result.releaseAuthorized, false)
    assert.equal(result.attested, false)
    assert.deepEqual(exchanges.map(x => x.url), ['/listings/demo-mls%3A701', '/listings/demo-board%3A702', '/mcp']
      .map(path => expected.baseUrl + path))
  }
})

test('reject ambiguous or private policy inputs and changed pins before either surface is contacted', async () => {
  let calls = 0
  for (const baseUrl of ['https://homes.test/dev', 'http://pr-1.homes.test', 'https://127.0.0.1',
    'https://user@pr-1.homes.test', 'https://pr-1.homes.test/?a=b', 'https://pr-1.homes.test/p/../x']) {
    await assert.rejects(run({
      policy: { ...policy, preview: { ...policy.preview, baseUrl } }, resolveSurface: () => { calls++ },
    }))
  }
  assert.equal(calls, 0)
  assert.throws(() => listingEvaluation({ profile: 'homes-update', profileSha256: '0'.repeat(64), compileGherkin }), /pin/)
})

test('a wrong origin, revision or repository cannot impersonate a registry entry', async () => {
  for (const override of [{ baseUrl: policy.preview.baseUrl }, { revision: policy.preview.revision },
    { repositoryId: 1 }, { surface: 'preview' }, { path: 'other.mdx' }, { deployment: '' }, { sourceDigest: 'mismatch' }]) {
    const { preview, production } = await run({
      resolveSurface: key => key.surface === 'production' ? { ...resolveSurface(key), ...override } : resolveSurface(key),
    })
    assert.equal(preview.status, 'pass')
    assert.equal(production.status, 'inconclusive')
    assert.deepEqual(production.exchanges, [])
  }
})

test('the operator can require deployment proof for every transport response', async () => {
  const report = await run({
    transport(url, init, subject) {
      const served = new URL(url).hostname === 'homes.test' ? 'c'.repeat(40) : policy.preview.revision
      if (served !== subject.revision) throw Error('Wrong revision at edge')
      return Response.json({})
    },
  })
  assert.equal(report.preview.status, 'pass')
  assert.equal(report.production.status, 'inconclusive')
})

test('a changed deployment, source or missing final binding discards even a passing evaluation', async () => {
  for (const override of [{ deployment: 'replacement' }, { source: 'other document' }, null]) {
    let calls = 0
    const { preview, production } = await run({
      resolveSurface(key) {
        if (key.surface === 'preview' && ++calls === 2) return override && { ...resolveSurface(key), ...override }
        return resolveSurface(key)
      },
    })
    assert.equal(preview.status, 'inconclusive')
    assert.equal(preview.evidence, undefined)
    assert.equal(production.status, 'pass')
  }
})

test('client-class headers survive, credentials are stripped, and redirects cannot be followed', async () => {
  const calls = []
  const report = await run({
    async evaluate({ subject, fetcher }) {
      await fetcher(subject.baseUrl + '/home', { headers: {
        Accept: 'application/json', 'User-Agent': 'agent', 'Sec-Fetch-Dest': 'document',
        Authorization: 'fixture', cookie: 'fixture', 'x-forwarded-host': 'other.test',
      } }).catch(() => {})
      return { status: 'pass' }
    },
    async transport(url, init) {
      calls.push(init)
      return Response.redirect('https://other.test')
    },
  })
  assert.equal(calls.length, 2)
  for (const init of calls) {
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    assert.deepEqual(init.headers, { accept: 'application/json', 'sec-fetch-dest': 'document', 'user-agent': 'agent' })
  }
  assert.equal(report.preview.status, 'inconclusive')
  assert.equal(report.production.status, 'inconclusive')
})

test('refuse off-site, prefix-escaping and unapproved POST requests even if an evaluator ignores errors', async () => {
  let calls = 0
  const report = await run({
    async evaluate({ subject, fetcher }) {
      await fetcher(subject.baseUrl + '/status')
      await fetcher('https://other.test/').catch(() => {})
      await fetcher(subject.baseUrl + '/mcp', { method: 'POST', body: '{}' }).catch(() => {})
      if (subject.surface === 'preview') {
        await fetcher('https://pr-1.homes.test/api/v10/status').catch(() => {})
        await fetcher(subject.baseUrl + '/..%2fescape').catch(() => {})
      }
      return { status: 'pass' }
    },
    transport: () => { calls++; return Response.json({}) },
  })
  assert.equal(calls, 2)
  assert.equal(report.preview.status, 'inconclusive')
  assert.equal(report.production.status, 'inconclusive')
  assert.equal((await run({ evaluate: () => ({ status: 'pass' }) })).production.status, 'inconclusive')
})
