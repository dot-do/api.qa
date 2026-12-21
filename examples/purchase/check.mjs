import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { buildChallenge, proveBinding } from './proof.mjs'
import { capture, expand, replay, resolveSubject } from './report.mjs'

import { recoveryChallenge } from './settlement.mjs'

function describe(proof, checkout, recovery) {
  console.log('Purchase key', proof.binding, proof.status, proof.theorem)
  console.log('Two serial, authorized and settled requests start from an empty ledger.')
  console.log('The first commits and loses its reply. The second completes.')
  const example = proof.counterexample
  if (example) {
    console.log(example.reason)
    console.log(
      example.first.join('/'),
      'then',
      example.second.join('/'),
      'expected',
      example.expected,
      'received',
      example.actual
    )
  }
  if (proof.reason) console.log(proof.reason)
  if (recovery) {
    console.log('Settlement table', recovery.status, recovery.theorem)
    console.log(
      'Serial histories with matching terms, trusted authority, eligibility and atomic durable receipts.'
    )
    if (recovery.reason) console.log(recovery.reason)
    if (recovery.counterexample) console.log('Wrong settlement cell', recovery.counterexample)
  }
  if (checkout?.restarts) console.log('Fresh checkout processes verified', checkout.restarts)
  if (checkout) {
    console.log(
      'Test checkout',
      checkout.status,
      checkout.reason ?? checkout.checked + ' observations'
    )
    if (checkout.status === 'pass')
      console.log(
        checkout.offers.join(' + '),
        checkout.orders,
        'orders,',
        checkout.charges,
        'simulated charges,',
        checkout.grants,
        'grants,',
        checkout.handoffs,
        'access handoffs'
      )
    console.log('Release unverified. Full host proof, fulfillment and deployment remain open.')
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      json: { type: 'boolean' },
      restart: { type: 'boolean' },
      expand: { type: 'boolean' },
      replay: { type: 'string' },
      proposal: { type: 'string' },
      challenge: { type: 'boolean' },
    },
  })
  const options = { durable: values.restart === true }
  if (options.durable && values.proposal !== undefined)
    throw Error('Check key proposals separately from the restart trial')
  if (values.expand) {
    if (values.replay !== undefined || values.proposal !== undefined || values.challenge)
      throw Error('Expansion inspects only the current definition')
    console.log(JSON.stringify(await expand(options), null, 2))
    return
  }
  if (values.replay !== undefined && (values.proposal !== undefined || values.challenge))
    throw Error('Replay requires an unchanged subject')
  let receipt
  if (values.proposal !== undefined || values.challenge) {
    const ctx = await resolveSubject(options)
    const binding = values.proposal ?? ctx.subject.binding
    if (values.challenge) {
      if (values.json) throw Error('The challenge is Lean source')
      const challenge = options.durable
        ? await recoveryChallenge(ctx, ctx.table)
        : await buildChallenge(ctx.root, ctx.program, binding)
      process.stdout.write(challenge.input)
      return
    }
    receipt = { verdict: { proof: await proveBinding(ctx.root, ctx.program, binding) } }
  } else if (values.replay !== undefined) {
    const { subject, observations } = JSON.parse(readFileSync(values.replay, 'utf8'))
    receipt = { subject, observations, verdict: await replay({ subject, observations }, options) }
  } else receipt = await capture(options)
  const { proof, checkout, recovery } = receipt.verdict
  if (values.json) console.log(JSON.stringify(receipt, null, 2))
  else {
    describe(proof, checkout, recovery)
    for (const g of receipt.verdict.guarantees ?? [])
      console.log(g.id, '·', g.formal, '·', g.observe, g.observation)
  }
  if (proof.status === 'refuted' || recovery?.status === 'refuted' || checkout?.status === 'fail')
    process.exitCode = 1
  else if (proof.status !== 'proved' || (checkout && checkout.status !== 'pass'))
    process.exitCode = 2
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
