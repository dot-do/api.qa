import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkTransactionHost } from './transaction.mjs'

const root = resolve(process.env.PRIMITIVES ?? '../primitives.org.ai')
const recorder = fileURLToPath(new URL('fixtures/record.mjs', import.meta.url))

test('SQLite receives the expected key and rolls back a failed commit before retry', async (t) => {
  await checkTransactionHost(root)
  const dir = mkdtempSync(join(tmpdir(), 'apiqa-grant-sql-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'ledger.sqlite')
  const key = { tenant: 'alpha', payment: 'pay42' }
  const input = { ...key, actorTenant: key.tenant, authorized: true, settled: true }
  const params = [key.tenant, key.payment]
  const begin = ['BEGIN IMMEDIATE', [], true]
  const read = (seen) => ['SELECT 1 FROM grants WHERE tenant=? AND payment=?', params, true, seen]
  const write = ['INSERT INTO grants (tenant,payment) VALUES (?,?)', params, true]
  const commit = ['COMMIT', [], false]

  function check(fault, exit, expected, rows, request = input) {
    const result = spawnSync(process.execPath, [recorder, root, file, fault], {
      env: { LEAN: process.env.LEAN ?? 'lean', PATH: process.env.PATH },
      input: JSON.stringify(request),
      encoding: 'utf8',
      timeout: 20000,
    })
    assert.equal(result.status, exit, result.stderr)
    assert.deepEqual(
      result.stdout
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
      expected
    )
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      assert.deepEqual(
        db
          .prepare('SELECT tenant,payment FROM grants')
          .all()
          .map((r) => ({ ...r })),
        rows
      )
    } finally {
      db.close()
    }
  }

  check('none', 0, [begin, read(false), commit, { status: 'deny' }], [], {
    ...input,
    actorTenant: 'other',
  })
  // SQLite accepts the INSERT but rejects COMMIT. This is outside executeSQL.
  const setup = new DatabaseSync(file)
  try {
    setup.exec(`
      CREATE TABLE owner (id TEXT PRIMARY KEY);
      CREATE TABLE audit (id TEXT REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TRIGGER auditGrant AFTER INSERT ON grants BEGIN
        INSERT INTO audit VALUES (NEW.tenant);
      END;
    `)
    check(
      'none',
      1,
      [
        begin,
        read(false),
        write,
        ['COMMIT', [], true, 'FOREIGN KEY constraint failed'],
        ['ROLLBACK', [], false],
      ],
      []
    )
    assert.equal(setup.prepare('SELECT count(*) AS n FROM audit').get().n, 0)
    setup.prepare('INSERT INTO owner VALUES (?)').run(key.tenant)
    check('before-commit', 75, [begin, read(false), write], [])
    check('after-commit', 76, [begin, read(false), write, commit], [key])
    check('none', 0, [begin, read(true), commit, { status: 'reuse', receipt: key }], [key])
    assert.equal(setup.prepare('SELECT count(*) AS n FROM audit').get().n, 1)
  } finally {
    setup.close()
  }
})
