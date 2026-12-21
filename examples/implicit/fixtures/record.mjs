// Child process for the verifier's bridge test. Forward calls to real SQLite.
// Write synchronously so a deliberate process exit cannot lose the trace.
import { readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const [, , root, file, fault] = process.argv
const { runTransaction } = await import(
  pathToFileURL(join(root, 'verification/implicit/transaction/host.mjs'))
)
const input = JSON.parse(readFileSync(0, 'utf8'))
const db = new DatabaseSync(file)
const log = (record) => writeSync(1, JSON.stringify(record) + '\n')

function trace(sql, params, perform, read = false) {
  let value
  try {
    value = perform()
  } catch (error) {
    log([sql, params, db.isTransaction, error.message])
    throw error
  }
  log([sql, params, db.isTransaction, ...(read ? [!!value] : [])])
  return value
}

const connection = {
  get isTransaction() {
    return db.isTransaction
  },
  exec(sql) {
    if (sql.startsWith('PRAGMA ') || sql.startsWith('CREATE TABLE ')) return db.exec(sql)
    return trace(sql, [], () => db.exec(sql))
  },
  prepare(sql) {
    const statement = db.prepare(sql)
    return {
      run: (...params) => trace(sql, params, () => statement.run(...params)),
      get: (...params) => trace(sql, params, () => statement.get(...params), true),
    }
  },
}

try {
  log(await runTransaction(connection, input, fault))
} finally {
  db.close()
}
