import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { Observer } from '../dist/src/http.js'
import * as compiler from '../../primitives.org.ai/packages/digital-specs/src/feature.mjs'
import { compileCases, compileFeature, verify } from '../../primitives.org.ai/packages/digital-specs/src/index.mjs'

// Approval lives on the verifier side. The digest covers expanded Gherkin,
// which does not include the MDXLD identity or the explanatory prose.
const approvedDigest = 'cb906de94931476d33d66320821ee1297bee8dbadbb7be7882b1c99e6a22e8ea'
const specId = 'https://example.com/specs/launch-announcement'
const digest = value => createHash('sha256').update(value).digest('hex')
const mapping = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))

const vocabulary = {
  id: 'pages@1',
  steps: [
    { phase: 'given', pattern: 'I am on the {surface} site', op: 'Page.select' },
    { phase: 'when', pattern: 'I read post "{id}"', op: 'Page.read' },
    { phase: 'then', pattern: 'the post API returns the title "{title}"', op: 'Page.post' },
    { phase: 'then', pattern: 'the MCP tool returns the same post and title', op: 'Page.mcp' },
    { phase: 'then', pattern: 'the HTML home page shows that title and omits "{other}"', op: 'Page.html' },
    { phase: 'then', pattern: 'the Markdown home page follows the same rule', op: 'Page.markdown' },
    { phase: 'then', pattern: 'the JSON home page returns that title', op: 'Page.json' },
  ],
}

function read(item) {
  if (item?.error || item?.truncated || !Number.isInteger(item?.status)) return
  if (item.status !== 200) return { status: item.status }
  try { return { status: 200, body: JSON.parse(item.body) } }
  catch { return { status: 200, body: null } }
}

const mime = item => item.contentType?.split(';')[0].trim().toLowerCase() ?? null
const text = value => typeof value === 'string' && value.length <= 256 ? value : null

function operations(plan) {
  return plan.cases.map(c => ({
    policy: c.proposedPolicy,
    steps: c.steps.map(({ op, args }) => ({ op, args })),
  }))
}

function approvedPage({ compileSpec, compileGherkin, feature, expectedDigest, uri = compileSpec ? 'page.mdx' : 'page.feature' }) {
  if (typeof feature !== 'string' || expectedDigest !== approvedDigest) throw Error('Unknown page feature digest')
  let document
  let gherkin = feature
  let identity = {}
  if (uri.endsWith('.mdx')) {
    if (typeof compileSpec !== 'function') throw Error('Supply the host mdxe/spec compiler')
    const assertions = mapping('./page.assertions.json')
    const predicates = mapping('./page.predicates.json')
    document = compileSpec(feature, { uri, compiler, assertions, predicates })
    const data = document.feature
    if (data?.$context !== 'https://schema.org.ai' || data.$type !== 'Feature' || data.$id !== specId) {
      throw Error('Unexpected launch announcement identity')
    }
    gherkin = compiler.toGherkin(data, { assertions, predicates })
    if (gherkin !== document.gherkin) throw Error('Inconsistent page feature expansion')
    identity = { specId, specSourceDigest: digest(feature) }
  } else if (!uri.endsWith('.feature')) {
    throw Error('Expected .mdx or .feature')
  }
  if (digest(gherkin) !== approvedDigest) throw Error('Page feature does not match the approved digest')
  const plan = compileFeature(gherkin, { uri, vocabulary })
  // Check host expansion independently against the exact approved bytes.
  // Missing operations or softened expectations must never reach a probe.
  if (!document && compileGherkin) document = compileGherkin(gherkin, { uri })
  if (document && !isDeepStrictEqual(operations(compileCases(document, { vocabulary })), operations(plan))) {
    throw Error('Page operations differ from the approved scenario')
  }
  return { plan, identity }
}

// The two approved examples determine both titles before contacting either
// deployment. Never learn the production expectation from a preview response.
export function pageEvaluation(options) {
  const { plan, identity } = approvedPage(options)
  const cases = new Map()
  for (const c of plan.cases) {
    if (c.proposedPolicy !== 'required' || c.steps.length !== vocabulary.steps.length ||
        c.steps.some((s, i) => s.op !== vocabulary.steps[i].op)) throw Error('Incomplete required page scenario')
    const [site, post, api, , html] = c.steps
    cases.set(site.args.surface, { id: post.args.id, title: api.args.title, other: html.args.other })
  }
  const preview = cases.get('preview'), production = cases.get('production')
  if (plan.cases.length !== 2 || !preview || !production || preview.id !== 'launch' || production.id !== 'launch' ||
      preview.title === production.title || preview.other !== production.title || production.other !== preview.title) {
    throw Error('Expected separate preview and production launch titles')
  }
  const body = { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'getPost', arguments: { id: 'launch' } } }
  async function evaluate({ subject, fetcher }) {
    if (typeof fetcher !== 'function') throw Error('Missing page transport')
    const { id, title, other } = cases.get(subject.surface)
    const observer = new Observer({
      fetcher, allowWrites: true, budget: 5, timeoutMs: 3000, delayMs: 0, maxBodyBytes: 65536,
    })
    const claims = [], observations = []
    function compare(id, expected, actual) {
      claims.push({ id, expected: { status: 200, ...expected } })
      if (actual) observations.push({ id, actual })
    }
    const post = read(await observer.observe('post', subject.baseUrl + '/posts/launch', { accept: 'application/json' }))
    compare('post', { id, title }, post && {
      status: post.status, id: text(post.body?.id), title: text(post.body?.title),
    })
    const mcp = read(await observer.observe('mcp', subject.baseUrl + '/mcp', { method: 'POST', accept: 'application/json', body }))
    const reply = mcp?.body
    const row = reply?.result?.structuredContent
    compare('mcp', { id, title, correlated: true }, mcp && {
      status: mcp.status, id: text(row?.id), title: text(row?.title),
      correlated: reply?.jsonrpc === '2.0' && reply.id === 8 && !('error' in reply) &&
        (reply.result?.isError === undefined || reply.result.isError === false),
    })
    for (const format of ['html', 'markdown']) {
      const role = 'home-' + format
      const item = await observer.observe(role, subject.baseUrl + '/', { accept: 'text/' + format })
      compare(role, { mime: 'text/' + format, containsTitle: true, containsOther: false }, !item.error && !item.truncated && {
        status: item.status, mime: mime(item),
        containsTitle: item.body?.includes(title) ?? false, containsOther: item.body?.includes(other) ?? false,
      })
    }
    const item = await observer.observe('home-json', subject.baseUrl + '/', { accept: 'application/json' })
    const home = read(item)
    compare('home-json', { title, mime: 'application/json' }, home && {
      status: home.status, mime: mime(item), title: text(home.body?.title),
    })
    const replay = { claims, observations }
    const { checks, status } = verify(replay)
    const ids = verdict => checks.filter(c => c.status === verdict).map(c => c.id)
    const failed = ids('fail'), inconclusive = ids('inconclusive')
    return {
      status, digest: approvedDigest, ...identity, title, failed, inconclusive, replay,
      summary: { pass: ids('pass').length, fail: failed.length, inconclusive: inconclusive.length },
    }
  }
  evaluate.approvedPost = Object.freeze({ path: '/mcp', body: JSON.stringify(body) })
  return Object.freeze(evaluate)
}
