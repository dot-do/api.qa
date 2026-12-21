import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { capture, grantTable, replay, subject } from './report.mjs'
import { challenge } from './proof.mjs'

function summary({ subject, verdict }) {
  const { implementation, grantModel } = verdict
  console.log('Base contract', subject.contracts.base.contract)
  console.log('Local program', subject.candidate)
  for (const { use, status, checked, total, findings } of implementation) {
    console.log(use, status, '(' + checked + '/' + total + ' observed)')
    for (const f of findings) console.log(' ', f.id, f.reason ?? f.problems.join(', '))
  }
  console.log('Grant model', grantModel.status, grantModel.reason ?? grantModel.theorem)
  if (grantModel.counterexample) console.log(grantModel.counterexample)
  console.log('Implementation proof', verdict.implementationProof)
  console.log('Deployment', verdict.deployment, '(local, unattested)')
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      json: { type: 'boolean' },
      replay: { type: 'string' },
      challenge: { type: 'boolean' },
    },
  })
  const root = resolve(
    process.env.PRIMITIVES ?? fileURLToPath(new URL('../../../primitives.org.ai', import.meta.url))
  )
  if (opts.challenge) {
    if (opts.json || opts.replay) throw Error('Use --challenge on its own')
    process.stdout.write(challenge(grantTable(root)))
    return
  }
  const { subject: pin, observations } =
    opts.replay !== undefined
      ? JSON.parse(readFileSync(opts.replay, 'utf8'))
      : await capture(root, await subject(root))
  const receipt = { subject: pin, observations }
  const verdict = await replay(root, receipt)
  const reviewed = { ...receipt, verdict }
  if (opts.json) console.log(JSON.stringify(reviewed, null, 2))
  else summary(reviewed)
  const states = [verdict.grantModel, ...verdict.implementation].map((r) => r.status)
  if (states.includes('refuted') || states.includes('fail')) process.exitCode = 1
  else if (states.includes('inconclusive')) process.exitCode = 2
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
