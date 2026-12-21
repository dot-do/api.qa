import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { buildChallenge, proveBinding } from './proof.mjs'
import { capture, expand, replay, resolveSubject } from './report.mjs'

function describe(proof, checkout) {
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
      expand: { type: 'boolean' },
      replay: { type: 'string' },
      proposal: { type: 'string' },
      challenge: { type: 'boolean' },
    },
  })
  if (values.expand) {
    if (values.replay !== undefined || values.proposal !== undefined || values.challenge)
      throw Error('Expansion inspects only the current definition')
    console.log(JSON.stringify(await expand(), null, 2))
    return
  }
  if (values.replay !== undefined && (values.proposal !== undefined || values.challenge))
    throw Error('Replay requires an unchanged subject')
  let receipt
  if (values.proposal !== undefined || values.challenge) {
    const ctx = await resolveSubject()
    const binding = values.proposal ?? ctx.subject.binding
    if (values.challenge) {
      if (values.json) throw Error('The challenge is Lean source')
      process.stdout.write((await buildChallenge(ctx.root, ctx.program, binding)).input)
      return
    }
    receipt = { verdict: { proof: await proveBinding(ctx.root, ctx.program, binding) } }
  } else if (values.replay !== undefined) {
    const { subject, observations } = JSON.parse(readFileSync(values.replay, 'utf8'))
    receipt = { subject, observations, verdict: await replay({ subject, observations }) }
  } else receipt = await capture()
  const { proof, checkout } = receipt.verdict
  if (values.json) console.log(JSON.stringify(receipt, null, 2))
  else describe(proof, checkout)
  if (proof.status === 'refuted' || checkout?.status === 'fail') process.exitCode = 1
  else if (proof.status !== 'proved' || (checkout && checkout.status !== 'pass'))
    process.exitCode = 2
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
