import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { AXP_PINNED_SPEC } from '../dist/src/pinned.js'
import { axpEvaluation } from './surface-axp.mjs'
import { verifySurfaces } from './surface-check.mjs'

// Reuse api.qa's existing TypeScript test fixture in memory. All requests
// remain local, including the alternate client-class and probe requests.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../test/axp-fixture.ts', import.meta.url))],
  format: 'esm', platform: 'node', bundle: true, write: false,
})
const { axpReferenceRoutes, urlAwareFetcher } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const fixture = urlAwareFetcher(axpReferenceRoutes())
const specText = readFileSync(new URL('../../axp.org.ai/spec/conformance/apis-ax-standard.spec.json', import.meta.url), 'utf8')
const { digest } = AXP_PINNED_SPEC
const evaluate = axpEvaluation({ specText, digest })
const policy = {
  repositoryId: 42, path: 'axp.feature',
  preview: { baseUrl: 'https://pr-1.homes.test', revision: 'a'.repeat(40) },
  production: { baseUrl: 'https://homes.test', revision: 'b'.repeat(40) },
}

async function observe(broken) {
  return verifySurfaces({
    policy, evaluate, resolveSurface: key => ({ ...key, deployment: key.revision }),
    async transport(url, init) {
      const { hostname, origin, pathname } = new URL(url)
      if (broken && origin === policy.production.baseUrl && pathname === '/llms.txt') return new Response(null, { status: 404 })
      // The reference fixture accepts good.example and publishes its own
      // hostname in the capability card. Mount it on each synthetic host.
      const r = await fixture(url.replace(hostname, 'good.example'), init)
      return new Response((await r.text()).replaceAll('good.example', hostname), { status: r.status, headers: r.headers })
    },
  })
}

test('AXP 2.6.0 preserves all 24 rows and separates applicable checks on both hosts', async () => {
  for (const result of Object.values(await observe(false))) {
    assert.equal(result.status, 'pass')
    const { evidence } = result
    assert.equal(evidence.name, AXP_PINNED_SPEC.name)
    assert.equal(evidence.version, '2.6.0')
    assert.equal(evidence.digest, digest)
    assert.deepEqual(evidence.summary, { pass: 16, fail: 0, notApplicable: 8 })
    assert.equal(evidence.requirements.length, 24)
    assert.ok(evidence.notApplicable.includes('check-capability-coverage'))
    assert.deepEqual(evidence.failed, [])
  }
})

test('removing production llms.txt reports the failed obligation only there', async () => {
  const { preview, production } = await observe(true)
  assert.equal(preview.status, 'pass')
  assert.equal(production.status, 'fail')
  assert.ok(production.evidence.failed.includes('llms-present'))
})

test('AXP rejects changed bytes, replacement digest and prefixed destinations before probing', async () => {
  assert.throws(() => axpEvaluation({ specText: specText + ' ', digest }), /digest/)
  assert.throws(() => axpEvaluation({ specText, digest: '0'.repeat(64) }), /digest/)
  let calls = 0
  await assert.rejects(evaluate({ subject: { baseUrl: policy.preview.baseUrl + '/p' }, fetcher: () => { calls++ } }), /root origin/)
  assert.equal(calls, 0)
})

test('real AXP discovery can initialize and list tools on the bound MCP route', async () => {
  const calls = []
  const results = await verifySurfaces({
    policy, evaluate, resolveSurface: key => ({ ...key, deployment: key.revision }),
    async transport(url, init) {
      const { hostname, origin, pathname } = new URL(url)
      if (pathname === '/.well-known/mcp/server.json') return Response.json({ remotes: [{ url: origin + '/mcp' }] })
      if (init.method === 'POST') {
        const { id, method } = JSON.parse(init.body)
        calls.push({ url, method })
        return Response.json({ jsonrpc: '2.0', id, result: id === 1 ? { capabilities: {} } : { tools: [] } })
      }
      const r = await fixture(url.replace(hostname, 'good.example'), init)
      return new Response((await r.text()).replaceAll('good.example', hostname), { status: r.status, headers: r.headers })
    },
  })
  assert.deepEqual(calls, [policy.preview, policy.production].flatMap(({ baseUrl }) =>
    ['initialize', 'tools/list'].map(method => ({ url: baseUrl + '/mcp', method }))))
  assert.equal(results.preview.status, 'pass')
  assert.equal(results.production.status, 'pass')
})

test('combining static read operations still rejects a changed tool, request id or path', async () => {
  const page = { path: '/mcp', body: JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'getPost' } }) }
  const sent = []
  async function combined({ subject, fetcher }) {
    for (const { body } of combined.approvedPosts) await fetcher(subject.baseUrl + '/mcp', { method: 'POST', body })
    for (const [path, body] of [
      ['/mcp', page.body.replace('getPost', 'editPost')], ['/mcp', page.body.replace('8', '9')], ['/other', page.body],
    ]) await fetcher(subject.baseUrl + path, { method: 'POST', body }).catch(() => {})
    return { status: 'pass' }
  }
  combined.approvedPosts = [...evaluate.approvedPosts, page]
  const report = await verifySurfaces({
    policy, evaluate: combined, resolveSurface: key => ({ ...key, deployment: key.revision }),
    transport(url, init) { sent.push(init.body); return Response.json({}) },
  })
  assert.deepEqual(sent, [...combined.approvedPosts, ...combined.approvedPosts].map(p => p.body))
  assert.equal(report.preview.status, 'inconclusive')
  assert.equal(report.production.status, 'inconclusive')
})
