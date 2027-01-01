// The operator supplies the policy, authenticated registry, restricted
// transport and evaluator. No target response can select any of these.
import { normalizeTarget } from '../dist/src/http.js'
import { createHash } from 'node:crypto'

const digest = source => createHash('sha256').update(source).digest('hex')

function target(policy, surface) {
  const { repositoryId, path } = policy
  const { baseUrl, revision } = policy[surface]
  const url = new URL(baseUrl)
  const prefix = url.pathname.replace(/\/$/, '')
  if (!Number.isSafeInteger(repositoryId) || repositoryId <= 0 || typeof path !== 'string' || !path.trim() ||
      typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision) || /^0+$/.test(revision) ||
      url.protocol !== 'https:' || url.hostname.endsWith('.') || normalizeTarget(baseUrl).origin !== url.origin ||
      !/^(?:\/[a-zA-Z0-9_~.-]+)*$/.test(prefix) ||
      ![url.origin + prefix, url.origin + prefix + '/'].includes(baseUrl)) throw Error('Invalid ' + surface + ' policy')
  return Object.freeze({ surface, repositoryId, path, baseUrl: url.origin + prefix, revision })
}

async function current(key, resolveSurface) {
  const record = await resolveSurface(key)
  if (!record || !Object.entries(key).every(([k, v]) => record[k] === v) ||
      typeof record.deployment !== 'string' || !record.deployment.trim() ||
      (record.source !== undefined && typeof record.source !== 'string')) return null
  const { source, deployment } = record
  const sourceDigest = source === undefined ? null : digest(source)
  if (record.sourceDigest !== undefined && record.sourceDigest !== sourceDigest) return null
  return { deployment, source, sourceDigest }
}

async function inspect(key, { evaluate, transport, resolveSurface, posts }) {
  const exchanges = []
  const base = new URL(key.baseUrl)
  const result = {
    subject: { ...key, hostname: base.hostname }, exchanges,
    attested: false, releaseAuthorized: false, observedAt: Date.now(),
  }
  const pending = reason => ({ ...result, status: 'inconclusive', reason })
  let first
  try { first = await current(key, resolveSurface) } catch { /* fail closed */ }
  if (!first) return pending('No matching registry entry')
  const { source, deployment, sourceDigest } = first
  const subject = Object.freeze({ ...result.subject, deployment, sourceDigest })
  result.subject = subject
  let rejected = false
  async function fetcher(raw, init = {}) {
    try {
      const url = new URL(raw)
      const method = init.method ?? 'GET'
      // Only a fixed, operator-approved POST body can pass. The default
      // evaluator has read access under the selected URL prefix only.
      const approved = method === 'POST' &&
        posts.some(post => url.href === key.baseUrl + post.path && init.body === post.body)
      if (url.origin !== base.origin || url.username || url.password || url.hash ||
          !(url.href === key.baseUrl || url.href.startsWith(key.baseUrl + '/')) ||
          /%(?:2f|5c|25|2e)/i.test(url.pathname) ||
          (!approved && (!['GET', 'HEAD'].includes(method) || init.body != null))) {
        throw Error('Unapproved request')
      }
      const headers = {}
      for (const [name, value] of new Headers(init.headers)) {
        if (/^(accept|content-type|user-agent|sec-fetch-[a-z-]+)$/.test(name)) headers[name] = value
      }
      // A deployment-aware transport can check the bound revision on every
      // response. This third argument is internal and never an HTTP header.
      const response = await transport(url.href, {
        method, headers, redirect: 'error', credentials: 'omit', cache: 'no-store',
        ...(approved ? { body: init.body } : {}), signal: init.signal ?? AbortSignal.timeout(10_000),
      }, subject)
      if (!(response instanceof Response) || response.redirected || (response.url && response.url !== url.href) ||
          (response.status >= 300 && response.status < 400)) throw Error('Unexpected response')
      exchanges.push({ method, url: url.href, status: response.status })
      return response
    } catch {
      // Observer can absorb a transport error. Keep it visible to this gate.
      rejected = true
      throw Error('Surface request unavailable or refused')
    }
  }
  let evidence
  try { evidence = await evaluate({ subject, source, fetcher }) }
  catch { return pending('Evaluation unavailable') }
  let latest
  try { latest = await current(key, resolveSurface) } catch { /* fail closed */ }
  if (!latest || deployment !== latest.deployment || sourceDigest !== latest.sourceDigest) {
    return pending('Surface changed during evaluation')
  }
  if (rejected || !exchanges.length) return pending('Incomplete surface observations')
  if (!['pass', 'fail', 'inconclusive'].includes(evidence?.status)) return pending('Unknown evaluation status')
  return { ...result, status: evidence.status, evidence }
}

export async function verifySurfaces({ policy, resolveSurface, transport, evaluate }) {
  if (![resolveSurface, transport, evaluate].every(f => typeof f === 'function')) throw Error('Missing operator adapter')
  const preview = target(policy, 'preview')
  const production = target(policy, 'production')
  if (new URL(preview.baseUrl).hostname === new URL(production.baseUrl).hostname) {
    throw Error('Expected distinct preview and production hosts')
  }
  const posts = structuredClone(evaluate.approvedPosts ?? [])
  if (!Array.isArray(posts)) throw Error('Expected static approved POSTs')
  if (evaluate.approvedPost) posts.push(structuredClone(evaluate.approvedPost))
  if (posts.some(post => post?.path !== '/mcp' || typeof post.body !== 'string' || !post.body)) {
    throw Error('Expected static MCP requests')
  }
  const options = { resolveSurface, transport, evaluate, posts }
  return {
    preview: await inspect(preview, options),
    production: await inspect(production, options),
  }
}
