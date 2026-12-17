// One App installation and one Test repository. No candidate-supplied URLs.
import { createPrivateKey, sign } from 'node:crypto'
import { pinnedProfiles, sha256 } from './listings-profiles.mjs'
import { verify } from '../../primitives.org.ai/packages/digital-specs/src/verify.mjs'
import { previewClaims, previewSubject } from './preview-verification.mjs'

export const checkName = 'api.qa / Test behavior'
export const testRepository = 'dot-do/preview-verification-test'
export const checkId = (policy, headSha, rerun = '') =>
  'api.qa-test-' + sha256(JSON.stringify([policy, headSha, rerun]))
const pin = '411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd'
const id = n => Number.isSafeInteger(n) && n > 0
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value) && !/^0+$/.test(value)

export function testPolicy({ appId, installationId, repositoryId, repository, runtimeDigest }) {
  if (repository !== testRepository || repositoryId !== 1501210163 || ![appId, installationId].every(id) ||
      typeof runtimeDigest !== 'string' || !/^[a-f0-9]{64}$/.test(runtimeDigest)) throw Error('Invalid Test identity')
  pinnedProfiles(pin)
  return Object.freeze({
    appId, installationId, repositoryId, runtimeDigest, execution: 'preview', namespace: 'homes.test',
    path: 'fixtures/homes.mdx', profile: 'homes-update', profileSha256: pin,
  })
}

const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url')
function assertion(key, appId, now) {
  const seconds = Math.floor(now() / 1000)
  const payload = encode({ iat: seconds - 60, exp: seconds + 480, iss: String(appId) })
  const bytes = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + payload
  return bytes + '.' + sign('RSA-SHA256', Buffer.from(bytes), key).toString('base64url')
}

export function testGitHub({ policy, pem, poll, transport = fetch, now = Date.now }) {
  const { appId, installationId, repositoryId } = policy
  const key = createPrivateKey(pem)
  if (key.asymmetricKeyType !== 'rsa') throw Error('Expected a GitHub App key')
  const permissions = { checks: 'write', ...(poll ? { pull_requests: 'read' } : {}) }
  let token, expiresAt = 0
  async function send(path, auth, method, input) {
    const response = await transport('https://api.github.com' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: {
        accept: 'application/vnd.github+json', authorization: 'Bearer ' + auth, 'content-type': 'application/json',
        'user-agent': 'api.qa-test', 'x-github-api-version': '2026-03-10',
      },
      ...(input ? { body: JSON.stringify(input) } : {}),
    })
    if (!response.ok) {
      if (response.status === 401) expiresAt = 0
      await response.body?.cancel()
      // Never propagate response bodies, secrets, headers or request payloads.
      throw Object.assign(Error('GitHub request failed'), { status: response.status })
    }
    return response.json()
  }
  async function api(path, method = 'GET', body) {
    if (now() + 60_000 >= expiresAt) {
      const result = await send('/app/installations/' + installationId + '/access_tokens',
        assertion(key, appId, now), 'POST', { repository_ids: [repositoryId], permissions })
      const expiry = Date.parse(result.expires_at)
      if (typeof result.token !== 'string' || !result.token || !(expiry > now() + 60_000)) {
        throw Error('No installation token')
      }
      token = result.token
      expiresAt = expiry
    }
    return send('/repos/' + testRepository + path, token, method, body)
  }

  async function discover() {
    if (!poll) throw Error('Polling disabled')
    const pulls = await api('/pulls?state=open&base=main&per_page=100')
    const heads = new Set(pulls.filter(p => p.state === 'open' && p.base?.ref === 'main' &&
      p.base?.repo?.id === repositoryId && p.head?.repo?.id === repositoryId && sha(p.head.sha))
      .map(p => p.head.sha))
    const jobs = []
    for (const headSha of heads) {
      const data = await api('/commits/' + headSha + '/check-suites?app_id=' + appId)
      const suites = data.check_suites.filter(s => s.app?.id === appId && s.head_sha === headSha && id(s.id))
      // Some installations have no suite until the App creates its first
      // run. Recover an interrupted POST before asking GitHub to create it.
      if (data.check_suites.length === 0) {
        const externalId = checkId(policy, headSha)
        const list = await api('/commits/' + headSha + '/check-runs?app_id=' + appId + '&filter=all&per_page=100')
        const run = findRun(list, externalId) ?? await createRun(headSha, externalId)
        const checkSuiteId = run.check_suite?.id
        if (!id(checkSuiteId)) throw Error('No GitHub suite for the Test run')
        checkRun(run, { headSha, checkSuiteId }, externalId)
        suites.push({ id: checkSuiteId })
      }
      if (!suites.length) continue
      if (suites.length !== 1) throw Error('Ambiguous Test suite')
      jobs.push({
        appId, installationId, repositoryId, headSha, checkSuiteId: suites[0].id,
        execution: 'preview', profileSha256: policy.profileSha256,
      })
    }
    return jobs
  }

  function findRun(list, externalId) {
    if (list.total_count !== list.check_runs.length) throw Error('Test suite exceeds fixture limit')
    const matches = list.check_runs.filter(run => run.external_id === externalId)
    if (matches.length > 1) throw Error('Ambiguous Test check')
    return matches[0]
  }
  function createRun(headSha, externalId) {
    return api('/check-runs', 'POST', {
      name: checkName, external_id: externalId, head_sha: headSha, status: 'in_progress',
      output: { title: 'Waiting for the Test preview', summary: 'Checking the corrected price over HTTP and MCP.' },
    })
  }
  function checkRun(run, job, externalId) {
    if (!id(run?.id) || run.head_sha !== job.headSha || run.check_suite?.id !== job.checkSuiteId ||
        run.app?.id !== appId || run.external_id !== externalId || run.name !== checkName) {
      throw Error('Check run identity mismatch')
    }
    return run
  }
  async function open(job, externalId) {
    previewSubject(job, policy)
    const path = '/check-suites/' + job.checkSuiteId
    const suite = await api(path)
    if (suite.id !== job.checkSuiteId || suite.app?.id !== appId || suite.head_sha !== job.headSha ||
        suite.repository?.id !== repositoryId) throw Error('GitHub suite identity mismatch')
    // Reconcile an interrupted create before submitting another POST.
    const list = await api(path + '/check-runs?filter=all&per_page=100')
    const run = findRun(list, externalId) ?? await createRun(job.headSha, externalId)
    return checkRun(run, job, externalId)
  }
  async function complete(job, externalId, runId, readCurrent) {
    previewSubject(job, policy)
    if (!id(runId)) throw Error('Missing Test run')
    const path = '/check-runs/' + runId
    const run = checkRun(await api(path), job, externalId)
    if (run.id !== runId) throw Error('Wrong Test run')
    if (run.status === 'completed') return run
    // Only determine the disposition after the last GitHub lookup.
    const report = await readCurrent()
    if (!report?.decision?.conclusion) return null
    const body = checkOutput(job, policy, report)
    const updated = checkRun(await api(path, 'PATCH', body), job, externalId)
    if (updated.id !== runId || updated.status !== 'completed' || updated.conclusion !== body.conclusion) {
      throw Error('Unconfirmed GitHub check')
    }
    return updated
  }
  return { discover, open, complete }
}

const disclosure = 'Test snapshot only. This check does not authorize a release.'
export function checkOutput(job, policy, report) {
  const { decision, envelope } = report
  if (decision.releaseAuthorized !== false || decision.dryRun !== true || report.status !== 'completed') {
    throw Error('Expected Test observations')
  }
  if (decision.status === 'inconclusive' && decision.conclusion === 'failure') {
    return { status: 'completed', conclusion: 'failure', output: {
      title: 'Test evidence unavailable', summary: 'No current, verified preview before the deadline. ' + disclosure,
    } }
  }
  const { result } = envelope.statement
  const { profile } = previewSubject(job, policy)
  const replay = verify({ claims: previewClaims(profile), observations: result.replay.observations })
  const conclusion = replay.passed ? 'success' : 'failure'
  if (!envelope.signature || decision.headSha !== job.headSha || decision.checkSuiteId !== job.checkSuiteId ||
      decision.deployment !== result.deployment || decision.status !== replay.status ||
      decision.conclusion !== conclusion || !id(result.generation)) throw Error('Unbound Test decision')
  const fields = {
    'homes-update/listing': ['HTTP listing', 'listing', 'listPrice'],
    'homes-update/wrong-source': ['Other source returns 404', 'isolated'],
    'homes-update/mcp': ['MCP listing', 'mcp', 'result.structuredContent.listPrice'],
    contract: ['Approved scenario and required policy', 'contract'],
    'mcp-reply': ['MCP reply matches the request', 'mcp'],
  }
  const rows = []
  const annotations = []
  for (const { id: claim, expected, actual, status } of replay.checks) {
    const [label, step, price] = fields[claim]
    let message = label
    if (claim === 'contract' && result.policyStatus === 'fail') message += ' expected required, proposed @warn'
    if (claim === 'contract' && status === 'fail' && result.policyStatus !== 'fail') {
      message += ' must match the approved homes-update scenario'
    }
    if (price && Number.isSafeInteger(actual?.[price])) message += ' expected ' + expected[price] + ', observed ' + actual[price]
    if (Number.isInteger(expected.status) && expected.status !== actual?.status) {
      message += ' expected HTTP ' + expected.status + ', observed ' + (Number.isInteger(actual?.status) ? actual.status : 'no response')
    }
    const line = result.lines?.[step]
    rows.push('- **' + status.toUpperCase() + '** ' + message + (id(line) ? ' (line ' + line + ')' : ''))
    if (status === 'fail' && id(line)) annotations.push({
      path: policy.path, start_line: line, end_line: line, annotation_level: 'failure', message,
    })
  }
  const count = replay.checks.filter(c => c.status === 'pass').length
  return {
    status: 'completed', conclusion,
    output: {
      title: count + '/5 checks passed for the corrected listing',
      summary: [policy.path + ' · Test generation ' + result.generation, '', ...rows, '', disclosure].join('\n'),
      ...(annotations.length ? { annotations } : {}),
    },
  }
}
