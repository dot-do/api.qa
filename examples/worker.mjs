// Test only. SQLite owns delivery deduplication and leases. The signed
// observations are durable, but a previous conclusion is never authoritative.
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { runPreviewCheck, verifyPreviewCheck } from './preview-check.mjs'
import { previewSubject } from './preview-verification.mjs'

export function openCheckWorker({
  filename, policy: config, resolveTest: lookupTest, compileGherkin, privateKey, publicKey,
  now = Date.now, retryMs = 1000, deadlineMs = 60_000, leaseMs = 10_000, ttlMs = 60_000,
}) {
  const policy = Object.freeze({ ...config })
  if (!filename || policy.execution !== 'preview' || typeof lookupTest !== 'function' ||
      typeof now !== 'function' || !publicKey ||
      ![retryMs, deadlineMs, leaseMs, ttlMs].every(n => Number.isSafeInteger(n) && n > 0) ||
      ttlMs > 60_000) throw Error('Invalid Test worker configuration')

  // The legacy in-memory demo omits the generation. Durable previews must
  // distinguish reopening the same bytes from their previous deployment.
  async function resolveTest(key) {
    const target = await lookupTest(key)
    if (target && (!Number.isSafeInteger(target.generation) || target.generation < 1)) {
      throw Error('Test preview generation missing')
    }
    return target
  }

  // An operator changing policy must never silently repurpose outstanding jobs.
  const scope = JSON.stringify([
    policy.appId, policy.installationId, policy.repositoryId, policy.expectedHeadSha,
    policy.profile, policy.profileSha256, policy.runtimeDigest, policy.namespace, policy.path,
  ])
  function clock() {
    const at = now()
    if (!Number.isSafeInteger(at) || at < 0 ||
        !Number.isSafeInteger(at + Math.max(retryMs, deadlineMs, leaseMs, ttlMs))) throw Error('Invalid worker clock')
    return at
  }

  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS check_jobs (
      id INTEGER PRIMARY KEY, scope TEXT NOT NULL, delivery TEXT NOT NULL,
      job TEXT NOT NULL, deadline INTEGER NOT NULL, next_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, lease TEXT, lease_until INTEGER,
      envelope TEXT, completed INTEGER NOT NULL DEFAULT 0, UNIQUE(scope, delivery)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS check_due ON check_jobs(scope, next_at, id) WHERE completed = 0;
  `)
  const insert = db.prepare(`
    INSERT INTO check_jobs (scope, delivery, job, deadline, next_at)
    VALUES (?,?,?,?,?) ON CONFLICT(scope,delivery) DO NOTHING
  `)
  const lookup = db.prepare('SELECT * FROM check_jobs WHERE scope = ? AND delivery = ?')
  const claim = db.prepare(`
    UPDATE check_jobs SET lease = ?, lease_until = ?, attempts = attempts + 1
    WHERE id = (
      SELECT id FROM check_jobs WHERE scope = ? AND completed = 0 AND next_at <= ?
        AND (lease IS NULL OR lease_until <= ?) ORDER BY next_at, id LIMIT 1
    ) RETURNING *
  `)
  const upcoming = db.prepare(`
    SELECT min(max(next_at, coalesce(lease_until, 0))) AS due
    FROM check_jobs WHERE scope = ? AND completed = 0
  `)
  const finish = db.prepare(`
    UPDATE check_jobs SET completed = ?, envelope = ?, next_at = ?, lease = NULL, lease_until = NULL
    WHERE id = ? AND lease = ? AND lease_until > ?
  `)

  function enqueueOnce(key, input) {
    if (typeof key !== 'string' || !key.trim()) throw Error('Expected a delivery key')
    const { appId, installationId, repositoryId, checkSuiteId, headSha, profileSha256, execution } = input
    const job = { appId, installationId, repositoryId, checkSuiteId, headSha, profileSha256, execution }
    previewSubject(job, policy)
    const at = clock()
    return insert.run(scope, key, JSON.stringify(job), at + deadlineMs, at).changes === 1
  }

  const identify = row => ({ key: row.delivery, job: JSON.parse(row.job), attempts: row.attempts })
  async function verify(row, job, envelope, reporting = false) {
    if (envelope) {
      const decision = await verifyPreviewCheck(envelope, {
        job, policy, publicKey, resolveTest, now: clock, deadlineMs: row.deadline,
      })
      // A registry outage can leave a valid signature in a waiting row.
      // Only a successful collection attempt can complete that job.
      if (!reporting || row.completed || decision.status === 'inconclusive') return decision
    }
    const expired = clock() >= row.deadline
    return {
      dryRun: true, releaseAuthorized: false, status: 'inconclusive', conclusion: expired ? 'failure' : null,
      reason: expired ? 'Check deadline elapsed' : 'Awaiting completed verification',
    }
  }

  async function processNext() {
    if (!privateKey || typeof compileGherkin !== 'function') throw Error('Test collector unavailable')
    const at = clock()
    const row = claim.get(randomUUID(), at + leaseMs, scope, at, at)
    if (!row) {
      const { due } = upcoming.get(scope)
      return due === null ? { status: 'empty' } : { status: 'busy', nextAttemptAt: due }
    }
    // No SQLite lock is held across probes. A process that crashes here or
    // loses its lease cannot overwrite the result of a replacement worker.
    const item = identify(row)
    const envelope = at >= row.deadline ? null : await runPreviewCheck(item.job, {
      policy, resolveTest, compileGherkin, privateKey, now: clock, ttlMs,
    })
    const decision = await verify(row, item.job, envelope)
    const done = decision.conclusion !== null
    const end = clock()
    const nextAttemptAt = Math.min(row.deadline, end + retryMs)
    if (!finish.run(Number(done), JSON.stringify(envelope), nextAttemptAt, row.id, row.lease, end).changes) {
      return { ...item, status: 'superseded' }
    }
    return {
      ...item, envelope, decision,
      ...(done ? { status: 'completed' } : { status: 'waiting', nextAttemptAt }),
    }
  }

  async function report(key) {
    const row = lookup.get(scope, key)
    if (!row) return null
    const item = identify(row)
    let envelope = null
    try { envelope = JSON.parse(row.envelope) } catch { /* Invalid evidence cannot pass. */ }
    const busy = row.lease_until > clock()
    const decision = await verify(row, item.job, envelope, true)
    return {
      ...item, envelope, decision,
      ...(row.completed ? { status: 'completed' } :
        { status: busy ? 'busy' : 'waiting', nextAttemptAt: busy ? row.lease_until : row.next_at }),
    }
  }

  // A reporter can recover pending deliveries after a restart without
  // receiving database credentials from the preview or persisting verdicts.
  const deliveries = db.prepare('SELECT delivery,job,completed FROM check_jobs WHERE scope = ? ORDER BY id')
  function listDeliveries() {
    return deliveries.all(scope).map(({ delivery, job, completed }) =>
      ({ key: delivery, job: JSON.parse(job), completed: Boolean(completed) }))
  }
  return { enqueueOnce, processNext, report, listDeliveries, close: () => db.close() }
}
