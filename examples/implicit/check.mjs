import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { capture, grantTable, replay, subject } from './report.mjs'
import { challenge, leanVersion } from './proof.mjs'
import { transactionChallenge } from './transaction.mjs'

function summary({ subject, verdict }) {
  const { implementation, grantModel } = verdict
  console.log('Base contract', subject.contracts.base.contract)
  console.log('Local program', subject.candidate)
  console.log('Grant runtime', subject.grantRuntime)
  for (const { use, status, checked, total, findings } of implementation) {
    console.log(use, status, '(' + checked + '/' + total + ' observed)')
    for (const f of findings) console.log(' ', f.id, f.reason ?? f.problems.join(', '))
  }
  console.log('Grant model', grantModel.status, grantModel.reason ?? grantModel.theorem)
  if (grantModel.counterexample) console.log(grantModel.counterexample)
  if (verdict.grantTransaction) {
    const tx = verdict.grantTransaction
    console.log('Grant transaction and reply', tx.status, tx.reason ?? tx.theorem)
    console.log('Proof scope', tx.scope)
    for (const assumption of tx.assumptions) console.log('  Assumes', assumption)
  }
  console.log('Whole implementation proof', verdict.implementationProof)
  console.log('Deployment', verdict.deployment, '(local, unattested)')
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      json: { type: 'boolean' },
      replay: { type: 'string' },
      challenge: { type: 'boolean' },
      transaction: { type: 'boolean' },
    },
  })
  const root = resolve(
    process.env.PRIMITIVES ?? fileURLToPath(new URL('../../../primitives.org.ai', import.meta.url))
  )
  const runtime = opts.transaction ? 'transaction' : 'node'
  if (opts.challenge) {
    if (opts.json || opts.replay !== undefined)
      throw Error('Cannot combine --challenge with --json or --replay')
    process.stdout.write(
      opts.transaction ? await transactionChallenge(root) : challenge(grantTable(root))
    )
    return
  }
  if (opts.transaction && opts.replay === undefined && !leanVersion()) {
    const unavailable = {
      status: 'inconclusive',
      reason: 'Lean 4.24.0 required to execute the transaction',
    }
    console.log(
      opts.json ? JSON.stringify(unavailable) : unavailable.status + ' · ' + unavailable.reason
    )
    process.exitCode = 2
    return
  }
  const { subject: pin, observations } =
    opts.replay !== undefined
      ? JSON.parse(readFileSync(opts.replay, 'utf8'))
      : await capture(root, await subject(root, runtime), runtime)
  const receipt = { subject: pin, observations }
  const verdict = await replay(root, receipt, runtime)
  const reviewed = { ...receipt, verdict }
  if (opts.json) console.log(JSON.stringify(reviewed, null, 2))
  else summary(reviewed)
  const states = [verdict.grantModel, ...verdict.implementation].map((r) => r.status)
  if (opts.transaction) states.push(verdict.grantTransaction.status)
  if (states.includes('refuted') || states.includes('fail')) process.exitCode = 1
  else if (states.includes('inconclusive')) process.exitCode = 2
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
