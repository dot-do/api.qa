import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadPreviewRuntime } from '../../dotdo/poc/definition-preview/runtime.mjs'
import { verifySurfaces } from './surface-check.mjs'
import { pageEvaluation } from './surface-page.mjs'

const feature = readFileSync(new URL('./page.feature', import.meta.url), 'utf8')
const expectedDigest = 'cb906de94931476d33d66320821ee1297bee8dbadbb7be7882b1c99e6a22e8ea'
const runtime = process.env.PREVIEW_RUNTIME_BUNDLE && await loadPreviewRuntime({
  bundle: readFileSync(process.env.PREVIEW_RUNTIME_BUNDLE),
  expectedRuntimeDigest: '0eaf3ed55a1e80d0a7908fb5402c16c0279485be23e9922ed68b88c4031c03e4',
})
const evaluate = pageEvaluation({ feature, expectedDigest, compileGherkin: runtime?.compileGherkin })
const policy = {
  repositoryId: 42, path: 'page.feature',
  preview: { baseUrl: 'https://pr-1.blog.test', revision: 'a'.repeat(40) },
  production: { baseUrl: 'https://blog.test', revision: 'b'.repeat(40) },
}

async function observe({ leak = false, mime, wrongId = false, stale = false } = {}) {
  const calls = []
  const result = await verifySurfaces({
    policy, evaluate, resolveSurface: key => ({ ...key, deployment: key.revision }),
    transport(url, { method, headers, body }) {
      const { origin, pathname } = new URL(url)
      const preview = origin === policy.preview.baseUrl
      const title = preview ? 'Doors open Friday' : 'Doors open Monday'
      const row = { id: 'launch', title }
      if (method === 'POST') {
        calls.push({ url, body: JSON.parse(body) })
        return Response.json({ jsonrpc: '2.0', id: preview && wrongId ? 9 : 8, result: { structuredContent: row } })
      }
      if (pathname === '/posts/launch') return Response.json(preview && stale ? { ...row, title: 'Doors open Monday' } : row)
      if (pathname !== '/') throw Error('Unexpected URL')
      const accept = headers.accept
      const text = title + (leak && preview ? ' Doors open Monday' : '')
      return new Response(accept === 'application/json' ? JSON.stringify({ title }) : text, {
        headers: { 'content-type': (preview && mime ? mime : accept) + '; charset=utf-8' },
      })
    },
  })
  return { ...result, calls }
}

test('one approved feature checks different launch dates at each URL, including getPost', async () => {
  const { preview, production, calls } = await observe()
  assert.equal(preview.evidence.title, 'Doors open Friday')
  assert.equal(production.evidence.title, 'Doors open Monday')
  for (const { evidence, exchanges } of [preview, production]) {
    assert.deepEqual(evidence.summary, { pass: 5, fail: 0, inconclusive: 0 })
    assert.equal(exchanges.length, 5)
    assert.equal(evidence.digest, expectedDigest)
  }
  assert.equal(calls.length, 2)
  for (const { url, body } of calls) {
    assert.equal(new URL(url).pathname, '/mcp')
    assert.deepEqual(body, { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'getPost', arguments: { id: 'launch' } } })
  }
})

test('mixed titles, stale HTTP and an unrelated MCP response fail independently', async () => {
  const { preview, production } = await observe({ leak: true, wrongId: true, stale: true })
  assert.equal(preview.status, 'fail')
  assert.deepEqual(preview.evidence.failed, ['post', 'mcp', 'home-html', 'home-markdown'])
  assert.equal(production.status, 'pass')
})

test('the correct title under the wrong home MIME type fails each representation', async () => {
  const { preview } = await observe({ mime: 'text/plain' })
  assert.deepEqual(preview.evidence.failed, ['home-html', 'home-markdown', 'home-json'])
})

test('feature drift is rejected before parsing', () => {
  let calls = 0
  assert.throws(() => pageEvaluation({
    feature: feature.replace('Friday', 'Sunday'), expectedDigest, compileGherkin() { calls++ },
  }), /digest/)
  assert.equal(calls, 0)
})
