import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { canonicalJson } from '../../dist/src/digest.js'
import { verifyPinnedSpec } from '../../dist/src/pinned.js'
import { expectedDigest, profile, target } from './profile.mjs'

function ledger(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db.prepare('SELECT tenant,payment FROM grants ORDER BY tenant,payment').all()
  } finally {
    db.close()
  }
}

function request(root, db, profiles, { variant, ...request }, runtime) {
  const { source, revision } = profiles[variant].contract
  const runLean = runtime === 'transaction' && request.op === 'Entitlement.grant'
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      ['run.mjs', db, ...(runLean ? ['--transaction'] : [])],
      {
        env: runLean ? { LEAN: process.env.LEAN ?? 'lean', PATH: process.env.PATH } : {},
        cwd: join(root, 'verification/implicit'),
        encoding: 'utf8',
        timeout: runLean ? 20000 : 10000,
      },
      (error, stdout) => {
        if (!error) return resolve(stdout)
        if (request.fault && !stdout && [75, 76].includes(error.code))
          return resolve(JSON.stringify({ exit: error.code }))
        reject(error)
      }
    )
    child.stdin.on('error', reject)
    child.stdin.end(JSON.stringify({ source, revision, ...request }))
  }).then(JSON.parse)
}

async function execute(root, db, profiles, { writers, readLedger, transition, ...body }, runtime) {
  if (readLedger) return ledger(db)
  if (transition) {
    const before = ledger(db)
    const reply = await request(root, db, profiles, body, runtime)
    return { before, reply, after: ledger(db) }
  }
  if (!writers) return request(root, db, profiles, body, runtime)
  // Start all deliveries before awaiting the first reply. Drain every writer
  // before reading the ledger or removing the database, even on failure.
  const results = await Promise.allSettled(
    Array.from({ length: writers }, () => request(root, db, profiles, body, runtime))
  )
  for (const result of results) if (result.status === 'rejected') throw result.reason
  return results.map((r) => r.value).sort((a, b) => a.result.status.localeCompare(b.result.status))
}

export async function observe(root, profiles, runtime = 'node') {
  const dir = mkdtempSync(join(tmpdir(), 'apiqa-implicit-'))
  try {
    return await verifyPinnedSpec(target, profile, {
      mode: 'local',
      seed: 1,
      expectedDigest,
      delayMs: 0,
      async fetcher(url, init) {
        if (!url.startsWith(target + '/check/') || init.method !== 'POST')
          return new Response(null, { status: 404 })
        const observation = await execute(
          root,
          join(dir, 'grants.sqlite'),
          profiles,
          JSON.parse(init.body),
          runtime
        )
        return new Response(canonicalJson({ observation }), {
          headers: { 'content-type': 'application/json' },
        })
      },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
