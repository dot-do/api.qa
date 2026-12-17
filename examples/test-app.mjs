// Run this process only from the operator's trusted Test checkout. Neither
// App credentials nor arbitrary candidate JavaScript enter the other service.
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { loadPreviewRuntime } from '../../dotdo/poc/definition-preview/runtime.mjs'
import { createRegistryClient } from '../../platform/github/registry.mjs'
import { receiveGitHubCheck } from './github-check.mjs'
import { sha256 } from './listings-profiles.mjs'
import { testGitHub, testPolicy } from './test-github.mjs'
import { openCheckWorker } from './worker.mjs'

const initial = job => ['suite', job.appId, job.checkSuiteId, job.headSha].join(':')
const warn = (phase, error) => console.error(JSON.stringify({
  service: 'api.qa-test', phase, status: Number.isInteger(error?.status) ? error.status : 'unavailable',
}))

// One scheduler per file. A queued job is also the durable intent to report.
// If the POST response was lost, the next open reconciles by external_id.
export function openTestApp({ filename, worker, github, policy, secret, log = console.log, onError = warn }) {
  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS test_publications (
      external_id TEXT PRIMARY KEY, run INTEGER NOT NULL, posted INTEGER NOT NULL
    ) STRICT
  `)
  const lookup = db.prepare('SELECT run,posted FROM test_publications WHERE external_id = ?')
  const save = db.prepare('INSERT OR REPLACE INTO test_publications VALUES (?,?,?)')
  const retry = new Map()
  async function receive(request) {
    const copy = request.clone()
    return receiveGitHubCheck(request, {
      policy, secret, async enqueueOnce(key, job) {
        // Called only after authentication. Polling and the first signed
        // delivery describe the same suite. Explicit reruns are separate.
        return worker.enqueueOnce((await copy.json()).action === 'rerequested' ? key : initial(job), job)
      },
    })
  }
  async function poll() {
    let added = 0
    for (const job of await github.discover()) {
      if (worker.enqueueOnce(initial(job), job)) added++
    }
    return added
  }
  async function publish() {
    for (const { key, job, completed } of worker.listDeliveries()) {
      const externalId = 'api.qa-test-' + sha256(JSON.stringify([policy, key, job]))
      const saved = lookup.get(externalId)
      if (saved?.posted || (saved && !completed) || retry.get(externalId) > Date.now()) continue
      try {
        let runId = saved?.run
        if (!saved) {
          const opened = await github.open(job, externalId)
          runId = opened.id
          save.run(externalId, runId, 0)
        }
        if (!completed) continue
        const result = await github.complete(job, externalId, runId, () => worker.report(key))
        if (!result) {
          retry.set(externalId, Date.now() + 10_000)
          continue
        }
        save.run(externalId, runId, 1)
        retry.delete(externalId)
        log(JSON.stringify({
          service: 'api.qa-test', runId, headSha: job.headSha, conclusion: result.conclusion, releaseAuthorized: false,
        }))
      } catch (error) {
        retry.set(externalId, Date.now() + 30_000)
        onError('publish', error)
      }
    }
  }
  async function tick() {
    const result = await worker.processNext()
    await publish()
    return result.status
  }
  return { receive, poll, tick, close() { db.close(); worker.close() } }
}

function privatePath(path, directory = false) {
  const info = statSync(path)
  if (!isAbsolute(path) || (info.mode & 0o077) || !(directory ? info.isDirectory() : info.isFile())) {
    throw Error('Expected a private operator path')
  }
  return path
}

async function evidenceKeys(filename) {
  const path = filename + '.ed25519'
  try {
    statSync(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const key = generateKeyPairSync('ed25519').privateKey
    writeFileSync(path, key.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 })
  }
  const key = createPrivateKey(readFileSync(privatePath(path)))
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Invalid Test observation key')
  const options = { name: 'Ed25519' }
  return {
    privateKey: await crypto.subtle.importKey('pkcs8', key.export({ format: 'der', type: 'pkcs8' }), options, false, ['sign']),
    publicKey: await crypto.subtle.importKey('spki', createPublicKey(key).export({ format: 'der', type: 'spki' }), options, false, ['verify']),
  }
}

async function listen(app, port) {
  const server = createServer({ requestTimeout: 10_000 }, async (req, res) => {
    if (req.url !== '/github/checks' || req.method !== 'POST') return res.writeHead(404).end()
    try {
      let length = 0
      const chunks = []
      for await (const chunk of req) {
        if ((length += chunk.length) > 1024 * 1024) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      const request = new Request('http://127.0.0.1/github/checks', {
        method: 'POST', headers: req.headers, body: Buffer.concat(chunks),
      })
      const reply = await app.receive(request)
      res.writeHead(reply.status, { 'cache-control': 'no-store', 'content-type': 'application/json' })
      res.end(await reply.text())
    } catch { res.writeHead(503).end() }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}

export async function runTestService(env) {
  const policy = testPolicy({
    repository: env.GITHUB_REPOSITORY, repositoryId: Number(env.GITHUB_REPOSITORY_ID),
    appId: Number(env.GITHUB_APP_ID), installationId: Number(env.GITHUB_INSTALLATION_ID),
    runtimeDigest: env.PREVIEW_RUNTIME_DIGEST,
  })
  const secret = env.GITHUB_WEBHOOK_SECRET
  const interval = Number(env.POLL_SECONDS ?? (secret ? 0 : 30))
  const port = Number(env.PORT ?? 8766)
  if (!Number.isSafeInteger(interval) || interval < 0 || (interval > 0 && interval < 5) ||
      (!interval && !secret) || (secret && (!secret.trim() || secret === env.REGISTRY_SECRET)) ||
      !Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid Test configuration')
  const filename = env.CHECKS_DATABASE
  privatePath(dirname(filename), true)
  const { compileGherkin } = await loadPreviewRuntime({
    bundle: readFileSync(env.PREVIEW_RUNTIME_BUNDLE), expectedRuntimeDigest: policy.runtimeDigest,
  })
  const resolveTest = createRegistryClient({ origin: env.REGISTRY_ORIGIN, secret: env.REGISTRY_SECRET })
  const github = testGitHub({
    policy, poll: Boolean(interval), pem: readFileSync(privatePath(env.GITHUB_PRIVATE_KEY_FILE)),
  })
  const worker = openCheckWorker({
    filename, policy, compileGherkin, resolveTest, ...await evidenceKeys(filename),
    deadlineMs: 300_000, leaseMs: 30_000, retryMs: 3000,
  })
  const app = openTestApp({ filename, worker, policy, github, secret })
  let server, stop = false, next = 0
  const shutdown = () => { stop = true }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  try {
    if (secret) server = await listen(app, port)
    console.log(JSON.stringify({ service: 'api.qa-test', pollSeconds: interval, webhook: Boolean(server), ready: true }))
    while (!stop) {
      if (interval && Date.now() >= next) {
        try { await app.poll() } catch (error) { warn('poll', error) }
        next = Date.now() + interval * 1000
      }
      try { await app.tick() } catch (error) { warn('collect', error) }
      await sleep(1000)
    }
  } finally {
    if (server) await new Promise(resolve => server.close(resolve))
    app.close()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.umask(0o077)
  try {
    const path = process.env.API_QA_TEST_CONFIG
    await runTestService(path ? JSON.parse(readFileSync(privatePath(path), 'utf8')) : process.env)
  } catch (error) {
    warn('startup', error)
    process.exitCode = 1
  }
}
