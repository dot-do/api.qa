import { createHash } from 'node:crypto'
import { Observer } from '../dist/src/http.js'
import { compileCases, compileFeature, verify } from '../../primitives.org.ai/packages/digital-specs/src/index.mjs'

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

// The two approved examples determine both titles before contacting either
// deployment. Never learn the production expectation from a preview response.
export function pageEvaluation({ compileGherkin, feature, expectedDigest }) {
  if (typeof feature !== 'string' || createHash('sha256').update(feature).digest('hex') !== expectedDigest) {
    throw Error('Page feature does not match the approved digest')
  }
  const uri = 'page.feature'
  const plan = compileGherkin === undefined
    ? compileFeature(feature, { uri, vocabulary })
    : compileCases(compileGherkin(feature, { uri }), { vocabulary })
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
      status, digest: expectedDigest, title, failed, inconclusive, replay,
      summary: { pass: ids('pass').length, fail: failed.length, inconclusive: inconclusive.length },
    }
  }
  evaluate.approvedPost = Object.freeze({ path: '/mcp', body: JSON.stringify(body) })
  return Object.freeze(evaluate)
}
