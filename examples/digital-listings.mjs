// Local adapter. Independently pinned profiles determine which proposed checks
// must run. Only the operator chooses the trusted fixtures.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { compileCases, compileFeature, verify } from '../../primitives.org.ai/packages/digital-specs/src/index.mjs'
import { verifyListings } from './verify-listings.mjs'
import { replayListings, replayStatus } from './listings-replay.mjs'
import { pinnedProfiles, sha256 } from './listings-profiles.mjs'

const sourceFile = new URL('./listings.feature', import.meta.url)

const vocabulary = {
  id: 'listings@1',
  steps: [
    { phase: 'given', pattern: 'the {business} API serves the {stage} snapshot', op: 'Listing.select' },
    { phase: 'when', pattern: 'I look up "{id}"', op: 'Listing.lookup' },
    { phase: 'then', pattern: 'HTTP returns 200 with that ID and price {price}', op: 'Listing.price' },
    { phase: 'then', pattern: 'HTTP returns 200 with that ID and title {title}', op: 'Listing.title' },
    { phase: 'then', pattern: 'HTTP returns 404', op: 'Listing.absent' },
    { phase: 'then', pattern: 'HTTP returns 404 for "{other}" from another source', op: 'Listing.isolated' },
    { phase: 'then', pattern: 'MCP returns the same fields', op: 'Listing.mirror' },
    { phase: 'then', pattern: 'MCP returns a tool error', op: 'Listing.error' },
  ],
}

function profile({ line, steps, tags, proposedPolicy }) {
  const [selection, lookup, response, isolation, mcp] = steps
  if (steps.length !== 5 || selection.op !== 'Listing.select' || lookup.op !== 'Listing.lookup' ||
      !['Listing.price', 'Listing.title', 'Listing.absent'].includes(response.op) ||
      isolation.op !== 'Listing.isolated' || !['Listing.mirror', 'Listing.error'].includes(mcp.op)) {
    throw Error('Expected snapshot, lookup, HTTP, source isolation and MCP in order at line ' + line)
  }
  const { business, stage } = selection.args
  const { id } = lookup.args
  const absent = response.op === 'Listing.absent'
  if (!['homes', 'jobs'].includes(business) || !['first', 'update', 'withdrawn'].includes(stage) ||
      absent !== (stage === 'withdrawn') || absent !== (mcp.op === 'Listing.error')) {
    throw Error('Inconsistent listing snapshot at line ' + line)
  }
  const paths = [{ path: 'id', equals: id }]
  if (response.op === 'Listing.price') {
    const { price } = response.args
    if (!/^(0|[1-9]\d*)$/.test(price) || !Number.isSafeInteger(Number(price))) {
      throw Error('Expected a whole price at line ' + line)
    }
    paths.push({ path: 'listPrice', equals: Number(price) })
  }
  if (response.op === 'Listing.title') paths.push({ path: 'title', equals: response.args.title })
  const listing = key => '/listings/' + encodeURIComponent(key)
  // Existing pinned profiles are mandatory by default. Preserve their exact
  // wire form unless the source requests a change to its release policy.
  const requested = proposedPolicy ?? (tags.includes('@warn') ? 'warn' : 'required')
  if (requested !== 'warn' && requested !== 'required') throw Error('Unknown scenario policy at line ' + line)
  const toolPaths = absent
    ? [{ path: 'result.isError', equals: true }]
    : paths.map(({ path, equals }) => ({ path: 'result.structuredContent.' + path, equals }))
  return {
    $type: 'PinnedSpec', name: business + '-' + stage, version: '1',
    ...(requested === 'required' ? {} : { proposedPolicy: requested }),
    requirements: [
      { id: 'listing', kind: 'endpoint', method: 'GET', path: listing(id),
        expect: absent ? { status: 404 } : { status: 200, paths } },
      { id: 'wrong-source', kind: 'endpoint', method: 'GET', path: listing(isolation.args.other),
        expect: { status: 404 } },
      { id: 'mcp', kind: 'endpoint', method: 'POST', path: '/mcp',
        body: { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'listings_get', arguments: { id } } },
        expect: { status: 200, paths: toolPaths } },
    ],
  }
}

export function compileListingProfiles(source) {
  const plan = compileFeature(source, { uri: 'listings.feature', vocabulary })
  if (plan.vocabulary !== vocabulary.id) throw Error('Expected the listings@1 vocabulary')
  return plan.cases.map(profile)
}

// Bind cases parsed by mdxe/gherkin under the verifier's own vocabulary.
export function compileListingCases(document) {
  return compileCases(document, { vocabulary }).cases.map(profile)
}

export async function verifyDigitalListings(directory, pin, source = readFileSync(sourceFile, 'utf8')) {
  const { profiles: expected, bytes } = pinnedProfiles(pin)
  const compiled = compileListingProfiles(source)
  if (compiled.length !== expected.length) throw Error('Incomplete or extra listing profiles')
  // The pin assigns each slot its identity. Every field, including the profile
  // name in that slot, must match before importing any target fixtures.
  const contract = verify({
    claims: expected.map(profile => ({ id: profile.name, expected: profile })),
    observations: compiled.map((actual, i) => ({ id: expected[i].name, actual })),
  })
  if (contract.status !== 'pass' || !contract.passed || contract.checks.length !== expected.length) {
    const differences = contract.checks.filter(row => row.status !== 'pass').map(row => row.id)
    throw Error('Feature differs from pinned listing profiles (' + contract.status + ') ' + differences.join(', '))
  }
  // Check the same bytes against the trusted local handler without a reread.
  const reports = []
  const control = []
  const evidence = await verifyListings(directory, pin, bytes, (report, { stale }) => {
    if (stale) control.push(report)
    else reports.push(report)
  }, { collectFailures: true })
  const replay = replayListings(expected, reports, control)
  const { listing, mcp, 'wrong-source': wrong } = evidence.staleControl.verdicts
  const gradesPass = evidence.profiles.every(row => row.passed) &&
    !evidence.staleControl.passed && listing === 'fail' && mcp === 'fail' && wrong === 'pass'
  const status = gradesPass ? replayStatus(replay) : 'fail'
  return {
    ...evidence, status, synthetic: true, attested: false, contractStatus: contract.status, replay,
    sourceSha256: sha256(source), vocabulary: vocabulary.id, vocabularySha256: sha256(JSON.stringify(vocabulary)),
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [, , directory, pin] = process.argv
    if (process.argv.length !== 4 || !directory || !pin) {
      throw Error('Usage: node examples/digital-listings.mjs <absolute listings directory> <profile SHA-256>')
    }
    const report = await verifyDigitalListings(directory, pin)
    console.log(JSON.stringify(report, null, 2))
    process.exitCode = { pass: 0, fail: 1, inconclusive: 2 }[report.status]
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
