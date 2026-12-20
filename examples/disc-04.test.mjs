import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { verify } from './disc-04.mjs'

test('the verifier pins its own loopback listener, phases and expectation set', async () => {
  await assert.rejects(verify([], assert.fail), /Incomplete/)
  for (const origin of ['https://shop.example', 'http://localhost:9000', 'http://127.0.0.1:9000/path']) {
    await assert.rejects(verify([{ origin, token: 'synthetic' }], assert.fail), /Invalid/)
  }
  const injected = { origin: 'http://127.0.0.1:8080', token: 'synthetic', expected: 'E2' }
  await assert.rejects(verify([injected], assert.fail), /Invalid/)
})

for (const fault of ['latest', 'wrong namespace', 'private miss', 'fallback', 'extra field', 'redirect']) {
  test('rejects ' + fault + ' even when the direct West read passes', async t => {
    const requests = []
    let origin
    const server = createServer((req, res) => {
      requests.push(req.method + ' ' + req.url)
      const west = req.url.startsWith('/teams/west/')
      const first = req.url === '/teams/west/saved/S7'
      const rpc = req.url === '/teams/west/rpc'
      const ok = first || rpc || (!west && fault === 'fallback')
      const headers = { 'cache-control': 'private, no-store', 'content-type': 'application/json' }
      if (ok) {
        headers['x-platform-namespace'] = encodeURIComponent('shop.example/teams/west')
        headers['x-platform-revision'] = encodeURIComponent(rpc && fault === 'wrong namespace' ? 'east@1' : 'west@1')
        headers['x-platform-release'] = 'R1'
      }
      if (rpc && fault === 'redirect') {
        res.writeHead(302, { location: '/teams/west/saved/S7' })
        return res.end()
      }
      const data = ok ? {
        $id: 'S7', $type: 'SavedAddress', url: origin + '/teams/west/saved/S7', note: 'side door',
        source: 'addresses/v1', edition: 'E1', record: 7,
        street: rpc && fault === 'latest' ? '54 North Road' : '45 North Road',
      } : { code: 'NOT_FOUND', error: 'Missing' }
      if (rpc && fault === 'extra field') data.internal = 'owner'
      if (!west && fault === 'private miss') data.error = 'Unauthorized'
      res.writeHead(ok ? 200 : 404, headers)
      res.end(JSON.stringify(data))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    origin = 'http://127.0.0.1:' + server.address().port
    await assert.rejects(verify([{ origin, token: 'synthetic' }], assert.fail), /check failed during original/)
    assert.deepEqual(requests.slice(0, 2), ['GET /teams/west/saved/S7', 'POST /teams/west/rpc'])
    if (fault === 'redirect') assert.equal(requests.length, 2)
    if (fault === 'fallback' || fault === 'private miss') assert.equal(requests[2], 'GET /teams/east/saved/S7')
  })
}
