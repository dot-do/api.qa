import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { schedule } from './schedule.mjs'

function readGrants(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return db
      .prepare('SELECT tenant,payment FROM grants ORDER BY tenant,payment')
      .all()
      .map((row) => ({ ...row }))
  } finally {
    db.close()
  }
}

function session(folder, root, tenant, file) {
  const child = fork(join(folder, 'observe.mjs'), [tenant, file], {
    execArgv: [],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    env: { PRIMITIVES: root, PATH: process.env.PATH, LEAN: process.env.LEAN ?? 'lean' },
  })
  const stopped = once(child, 'exit').catch(() => {})
  async function request(message) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30000)
    const abort = () => controller.abort()
    child.once('exit', abort)
    try {
      const response = once(child, 'message', { signal: controller.signal })
      child.send(message)
      const [reply] = await response
      return reply
    } finally {
      clearTimeout(timeout)
      child.removeListener('exit', abort)
    }
  }
  return {
    request,
    async stop() {
      if (child.connected) child.disconnect()
      const timeout = setTimeout(() => child.kill(), 1500)
      try {
        await stopped
      } finally {
        clearTimeout(timeout)
      }
    },
  }
}

// A separate checkout process per tenant shares one disposable SQLite ledger.
// Request history separately, even after a dropped reply or a refusal.
export async function observe(folder, root, policy, { restartBefore } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'apiqa-purchase-'))
  const file = join(dir, 'grants.sqlite')
  const clients = new Map()
  const observations = []
  try {
    for (const { id, command } of schedule(policy)) {
      const { tenant } = command
      // Only the negative control replaces the in-memory checkout. Retain
      // the same grant database so one grant alone cannot mask lost billing state.
      if (id === restartBefore) {
        await clients.get(tenant).stop()
        clients.delete(tenant)
      }
      if (!clients.has(tenant)) clients.set(tenant, session(folder, root, tenant, file))
      const { request } = clients.get(tenant)
      const reply = await request(command)
      const history = await request({ op: 'history' })
      observations.push({ id, reply, history: history.result, grants: readGrants(file) })
    }
    return observations
  } finally {
    await Promise.all([...clients.values()].map((c) => c.stop()))
    rmSync(dir, { recursive: true, force: true })
  }
}
