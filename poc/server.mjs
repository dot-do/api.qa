#!/usr/bin/env node
/**
 * PoC (studio#32) — HTTP path, Node host: POST vitest-style suite source,
 * get structured results back. Same sandbox semantics as run-file.mjs
 * (localExecRunner — closed imports, network floor, verb gate, seeded PRNG,
 * breaker, fail-closed fold). For WORKERS-GRADE isolation over HTTP see
 * poc/worker.ts (workerd + Worker Loader isolates) — this Node server is the
 * dev-parity face of the same dialect.
 *
 *   node poc/server.mjs [port]
 *
 *   curl -X POST localhost:8123/run --data-binary @poc/sample-suite.mjs
 *   curl -X POST 'localhost:8123/run?origin=https://example.com&seed=7&sandbox=1' \
 *        -H 'content-type: text/javascript' --data-binary @suite.mjs
 *
 * Or JSON: POST /run  {"source": "...", "origin": "...", "seed": 7,
 *                      "sandbox": false, "artifactKind": "document"}
 */
import { createServer } from 'node:http'
import { localExecRunner } from '../dist/src/exec/dialect.js'

const PORT = Number(process.argv[2] ?? 8123)
const runner = localExecRunner()

const USAGE = {
  poc: 'studio#32 dynamic vitest-compatible execution',
  endpoint: 'POST /run',
  bodies: [
    'raw JS module source (content-type text/javascript or none) + query params origin/seed/sandbox/kind',
    'JSON {source, origin?, seed?, sandbox?, artifactKind?, exportName?, vars?}',
  ],
  result: "ExecRunOutcome: {status:'ran', registered, results:[{name,status,durationMs,reason?}], appliedLimits, elapsedWallMs} | {status:'failed', reason} — never a crash, never a silent pass",
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const json = (code, data) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(data, null, 2))
  }
  if (req.method !== 'POST' || url.pathname !== '/run') return json(200, USAGE)

  const chunks = []
  for await (const c of req) chunks.push(c)
  const raw = Buffer.concat(chunks).toString('utf8')

  let source = raw
  let origin = url.searchParams.get('origin') ?? 'https://example.com'
  let seed = Number(url.searchParams.get('seed') ?? 42)
  let sandbox = url.searchParams.get('sandbox') === '1'
  let artifactKind = url.searchParams.get('kind') === 'module' ? 'module' : 'document'
  let exportName
  let vars = {}
  if ((req.headers['content-type'] ?? '').includes('application/json')) {
    let body
    try {
      body = JSON.parse(raw)
    } catch (err) {
      return json(400, { error: `unparseable JSON body: ${err.message}` })
    }
    if (typeof body.source !== 'string') return json(400, { error: 'JSON body must carry a string `source`' })
    source = body.source
    origin = body.origin ?? origin
    seed = body.seed ?? seed
    sandbox = body.sandbox ?? sandbox
    artifactKind = body.artifactKind ?? artifactKind
    exportName = body.exportName
    vars = body.vars ?? {}
  }
  if (source.trim() === '') return json(400, { error: 'empty suite source' })

  const outcome = await runner.run({
    artifactKind,
    testsSource: source,
    exportName,
    origin,
    vars,
    environment: 'public',
    sandbox,
    seed,
    declarativeRows: 0,
  })
  json(200, outcome)
}).listen(PORT, () => {
  console.log(`poc exec server: http://localhost:${PORT}  (POST /run)`)
})
