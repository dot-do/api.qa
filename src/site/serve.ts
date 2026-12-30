/**
 * serve.ts: the site as the Worker sends it. pages.ts says what's on a page;
 * this puts it in a document with a title, a share image and the scripts, and
 * decides which address gets which page.
 *
 * Nothing here checks an API or reads the network. The Worker hands over a
 * report and gets a page back.
 */
import type { VerificationReport } from '../types.js'
import samples from './samples.json'
import { CHECKS, HONEST, host, sentence, silent, whole, type Report } from './checks.js'
import { PAGES } from './docs.js'
import {
  agent,
  an,
  esc,
  footer,
  home,
  markdown,
  nav,
  page,
  report,
  slugOf,
  sprite,
  unanswered,
  waiting,
} from './pages.js'

export { host, silent, type Report }

const ORIGIN = 'https://api.qa'
/** Our own domains, so a report on one of them says so. */
const OURS: Record<string, string> = {
  'api.qa': 'This is us, so check this one twice.',
  'apis.ax': 'We run apis.ax too, so check this one twice.',
}
/** The real reports on the home page. samples.json is what they were on 29 December 2026; the Worker swaps in a newer one when it has it. */
export const SAMPLES = samples as unknown as Report[]

/** Runs before anything is drawn, so the page never flashes the wrong way round. */
const THEME = `{const r=document.documentElement;let t='';try{t=localStorage.getItem('theme')||''}catch{}r.dataset.theme=t||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');r.classList.add('js')}`

interface Doc {
  title: string
  description: string
  /** The address people should share. None for an error. */
  path?: string
  image: string
  alt: string
  /** Changes with every deploy, so a browser never mixes an old script with a new page. */
  version: string
  data?: object
}

const plain = (s: string): string =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
/** JSON that's safe inside a script tag. */
const inline = (o: unknown): string =>
  JSON.stringify(o)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

function open(d: Doc): string {
  const title = esc(plain(d.title)),
    description = esc(plain(d.description)),
    v = encodeURIComponent(d.version),
    image = `${ORIGIN}${d.image}`
  return `<!doctype html>
<html lang="en" data-view="human">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
${
  d.path === undefined
    ? '<meta name="robots" content="noindex">'
    : `<link rel="canonical" href="${ORIGIN}${d.path}">
<link rel="alternate" type="text/markdown" href="${ORIGIN}${d.path}">`
}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme:light)" content="#232323">
<meta name="theme-color" media="(prefers-color-scheme:dark)" content="#171717">
<script>${THEME}</script>
<link rel="preload" href="/_site/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/_site/geist-mono.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/_site/site.css?v=${v}">
<script type="module" src="/_site/site.js?v=${v}"></script>
<link rel="icon" href="/favicon.svg?v=${v}" type="image/svg+xml">
<link rel="alternate icon" href="/favicon.ico?v=${v}" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=${v}">
<meta property="og:site_name" content="api.qa">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
${d.path === undefined ? '' : `<meta property="og:url" content="${ORIGIN}${d.path}">\n`}<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(d.alt)}">
<meta name="twitter:card" content="summary_large_image">
${d.data ? `<script type="application/ld+json">${inline(d.data)}</script>\n` : ''}</head>
<body>
${sprite}
${nav()}
`
}
const close = (): string => `
${agent}
${footer()}
</body>
</html>
`

/** Everything the page's script needs from a report. A long answer is cut, because the whole one is in the JSON. */
export function slim<R extends Report>(r: R): R {
  return {
    ...r,
    checks: (r.checks ?? []).map(({ contractDiff: _, ...c }) => c),
    evidence: {
      ...r.evidence,
      items: (r.evidence?.items ?? []).map((e) => ({
        ...e,
        headers: {},
        body: e.body && e.body.length > 700 ? `${e.body.slice(0, 700)}\n` : e.body,
      })),
    },
  }
}
const embed = (id: string, o: unknown): string => `<script type="application/json" id="${id}">${inline(o)}</script>`

const HOME = {
  title: 'api.qa: can an agent use your API?',
  description:
    'Ten checks run from the outside, the way an agent would, with no key and no account. You get a grade you can prove.',
}
const CARD = { image: '/og/home.png', alt: 'api.qa: can an agent use your API?' }

export function homePage(version: string, reports: Report[] = SAMPLES): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'api.qa',
    url: ORIGIN,
    description: HOME.description,
    publisher: { '@type': 'Organization', name: 'Do Industries, Inc.', email: 'team@do.industries' },
  }
  return (
    open({ ...HOME, ...CARD, path: '/', version, data }) +
    home(reports) +
    embed('samples', Object.fromEntries(reports.map((r) => [host(r), slim(r)]))) +
    close()
  )
}

/** The same address, for an agent. A report's markdown is what the home page shows as "what curl gets". */
export const reportMd = (r: VerificationReport): string => markdown(r)

/** The start of a report's digest. It's in the address of its share image, so a new report gets a new picture. */
export const fingerprint = (r: Report): string =>
  (r.attestation?.reportDigest ?? r.discovery?.evidenceDigest ?? '').slice(0, 12)
const gradeCard = (r: Report): Pick<Doc, 'image' | 'alt'> => ({
  image: `/og/${host(r)}.png?v=${fingerprint(r)}`,
  alt: `${host(r)} gets ${an(r.grade)} ${r.grade} from api.qa`,
})
/** What search engines read: who checked, what they checked and the score. */
const review = (r: Report): object => ({
  '@context': 'https://schema.org',
  '@type': 'ClaimReview',
  url: `${ORIGIN}/${host(r)}`,
  claimReviewed: `An AI agent can use ${host(r)} by itself`,
  reviewRating: {
    '@type': 'Rating',
    ratingValue: whole(r).axScore.points,
    bestRating: whole(r).axScore.max,
    worstRating: 0,
    alternateName: r.grade,
  },
  author: { '@type': 'Organization', name: 'api.qa', url: ORIGIN },
  datePublished: r.verifiedAt,
})
/** A domain where nothing answered is a typo more often than a bad API, so people get told that instead of an F. */
const nobody = (r: Report): string => unanswered(host(r), 'Nothing answered', sentence(r))
const reportBody = (r: Report): string => report(r, { same: OURS[host(r)] }) + embed('rp-data', slim(r))

export function reportPage(r: Report, version: string): string {
  const h = host(r)
  if (silent(r))
    return open({ title: `Nothing answered at ${h}`, description: sentence(r), ...CARD, version }) + nobody(r) + close()
  return (
    open({
      title: `${h} gets ${an(r.grade)} ${r.grade} from api.qa`,
      description: sentence(r),
      path: `/${h}`,
      ...gradeCard(r),
      version,
      data: review(r),
    }) +
    reportBody(r) +
    close()
  )
}

/**
 * A check takes a few seconds, so a browser gets the page in two parts: this
 * one straight away, then `reportRest` or `failedRest` when the check is done.
 */
export const reportStart = (domain: string, version: string): string =>
  open({
    title: `${domain} on api.qa`,
    description: `Can an agent use ${domain}? Ten checks, run from the outside.`,
    path: `/${domain}`,
    image: `/og/${domain}.png`,
    alt: `The grade for ${domain}`,
    version,
  }) + waiting(domain)
const DONE = '<style>#wait{display:none}</style>'
export const reportRest = (r: Report): string =>
  silent(r)
    ? DONE + nobody(r) + close()
    : `${DONE}${reportBody(r)}<script type="application/ld+json">${inline(review(r))}</script>${close()}`
export const failedRest = (domain: string): string =>
  DONE +
  unanswered(
    domain,
    'The check didn’t finish',
    `Something went wrong while we were asking ${domain}. Try it again in a minute.`,
  ) +
  close()

/** Someone else just asked about this domain, and there's no saved report to show. */
export function busyPage(domain: string, retryAfterMs: number, version: string): string {
  const s = Math.max(1, Math.ceil(retryAfterMs / 1000))
  return (
    open({ title: `${domain} is being checked`, description: 'Try again in a moment.', ...CARD, version }) +
    unanswered(
      domain,
      'Give it a moment',
      `Someone just had ${domain} checked, and we don’t ask the same API twice in a row. Try again in ${s} ${s === 1 ? 'second' : 'seconds'}.`,
    ) +
    close()
  )
}
/** A domain the checker won't or can't ask, such as a private address. */
export const refusedPage = (domain: string, version: string): string =>
  open({ title: `${domain} can’t be checked`, description: 'Only a public API can be checked.', ...CARD, version }) +
  unanswered(domain, 'We can’t check that one', 'Only an address on the public internet can be checked.', false) +
  close()

/** Every page that isn't the home page or a report: the checks, how it works, docs, pricing, legal. `path` has no slash at the start. */
export function sitePage(path: string, version: string): { html: string; md: string } | null {
  const p = page(path)
  if (!p) return null
  const title = /api\.qa/.test(p.title) ? p.title : `${p.title}: api.qa`
  return { md: p.md, html: open({ title, description: p.lead, path: `/${path}`, ...CARD, version }) + p.html + close() }
}
export function lostPage(version: string): { html: string; md: string } {
  const p = page('lost')!
  return { md: p.md, html: open({ title: p.title, description: p.lead, ...CARD, version }) + p.html + close() }
}

/** Reports aren't listed. They change by the minute, and which domains people ask about is theirs to share. */
export function sitemap(): string {
  const paths = ['', ...Object.keys(PAGES), 'checks', ...[...CHECKS, ...HONEST].map((c) => `checks/${slugOf(c.id)}`)]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `<url><loc>${ORIGIN}/${p}</loc></url>`).join('\n')}\n</urlset>\n`
}
export const ROBOTS = `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`
