// Every page as a function: data in, HTML out, and the same page as markdown.
// The Worker calls these to answer a request, and the browser calls the same ones to show a report that just arrived.
import { ChevronRight, ChevronUp, Moon, Plus, Sun } from 'lucide-static'
import { inner, logo } from '../icons.js'
import type { CheckResult, Evidence } from '../types.js'
import {
  CHECKS,
  HONEST,
  MORE,
  whole,
  sentence,
  failing,
  host,
  prompt,
  type Question,
  type Report,
  type ToFix,
  type WholeReport,
} from './checks.js'
import { GUIDE, STAGES, TRICKS, LADDER, ASKED } from './guide.js'
import { LAUNCH } from './launch.js'
import { CHECKS_PAGE, LOST, PAGES, block, blockMd, type Head, type Kit } from './docs.js'

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
/** Addresses: a page, a report, and a part of the home page. */
export const L = (p: string) => '/' + p,
  R = (d: string) => '/' + d,
  H = (id: string) => (id === 'top' ? '/' : '/#' + id)
// Icons come from Lucide, as everywhere in this repo (see ../icons.ts). They're drawn once in a sprite and used by name.
const ICONS: [name: string, svg: string, width: number][] = [
  ['up', ChevronUp, 2],
  ['go', ChevronRight, 1.8],
  ['sun', Sun, 0],
  ['moon', Moon, 0],
]
/** The plus on a fold. Its upright stroke turns away when the fold opens, so it's named. */
const PLUS = `<svg class="pm" viewBox="0 0 24 24" aria-hidden="true">${inner(Plus).replace('<path d="M12 5', '<path class="v" d="M12 5')}</svg>`
const use = (i: string): string => (i === 'turn' ? PLUS : `<svg aria-hidden="true"><use href="#i-${i}"/></svg>`)
export const sprite = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${ICONS.map(([id, svg, w]) => `<symbol id="i-${id}" viewBox="0 0 24 24">${w ? inner(svg).replace(/<path/g, `<path stroke-width="${w}"`) : inner(svg)}</symbol>`).join('')}</svg>`
export const slugOf = (id: string): string =>
  GUIDE[id]!.name.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '')
const ALL: Question[] = [...CHECKS, ...HONEST]

// ---------- parts
const goo = (a: string, b: string, attr = '', tag = 'button') =>
  `<${tag} class="goo" ${tag === 'button' ? 'type="button" ' : ''}${attr}><span>${a}</span><span>${b}</span></${tag}>`
const btn = (t: string, attr = '', tag = 'a', c = '') =>
  `<${tag} class="btn${c}" ${tag === 'button' ? 'type="button" ' : ''}${attr}><span>${t}</span></${tag}>`
/** A section. On the dark material it tears into the light one above (`up`) and below (`down`). */
const sheet = (id: string, name: string, fact: string, body: string, dk = false, cls = '') =>
  `<section class="${dk ? 'dk up down' : 'lt'}${cls ? ' ' + cls : ''}"${id ? ` id="${id}"` : ''}>${dk ? '<canvas class="edge up" aria-hidden="true"></canvas>' : ''}<div class="wrap"><p class="rule"><span>${name}</span><span>${fact}</span></p>${body}</div>${dk ? '<canvas class="edge" aria-hidden="true"></canvas>' : ''}</section>`
const head = (h: string, p: string) => `<div class="head"><h2>${h}</h2><p>${p}</p></div>`
const form = (id: string, label: string) =>
  `<form class="run" data-run action="/"><label class="sr" for="${id}">${label}</label><div class="field"><input id="${id}" name="domain" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="your-api.com" maxlength="120"></div>${goo('Get', 'The grade').replace('type="button"', 'type="submit"')}</form>`
const when = (t: string, short = false) =>
  new Date(t)
    .toLocaleString('en-GB', {
      month: short ? 'short' : 'long',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    })
    .replace(' at ', ', ') + ' UTC'
const WORD: Record<string, string> = { pass: 'Yes', fail: 'No', skip: 'Not used' }
const path = (u: string) => {
  try {
    const x = new URL(u)
    return x.pathname + x.search
  } catch {
    return u
  }
}
/** The color of a grade: an A- is an A's green. */
const tone = (g: string) => (g === 'A+' ? g : g.slice(0, 1))
const asked = (r: Report) => r.evidence.items.length,
  stamp = (r: Report) => (r.attestation ? r.attestation.reportDigest : r.discovery.evidenceDigest)
export const an = (g: string) => (/^[AF]/.test(g) ? 'an' : 'a')
/** `code` and [links](to) inside a sentence. */
const inl = (s: string) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(
      /\[([^\]]+)\]\(([^)]+)\)/g,
      (_m, t: string, u: string) =>
        `<a class="tl" href="${/^(https?:|mailto:)/.test(u) ? u : u.startsWith('@') ? R(u.slice(1)) : L(u)}">${t}</a>`,
    )
/** A prompt is sentences, so it wraps. Code keeps its lines and scrolls sideways. */
const code = (title: string, text: string) =>
  `<div class="snip dk${/your (coding )?agent$/.test(title) ? ' prose' : ''}" data-file="${esc(title)}"><button class="btn cp" type="button" data-copyme><span>Copy</span></button><pre>${paint(text)}</pre></div>`
/** Color for values, weight for keys and commands. Nothing else. */
export const paint = (s: string) =>
  esc(s)
    .replace(/(&quot;[^&\n]*?&quot;)(\s*:)/g, '<b>$1</b>$2')
    .replace(
      /(:\s*|\[\s*|,\s*|\(\s*)(&quot;(?:(?!&quot;).)*?&quot;|-?\d[\d.]*|true|false|null)(?=[\s,\]})]|$)/gm,
      '$1<i>$2</i>',
    )
    .replace(
      /^((?:curl|npx|git|npm|GET|POST|HTTP\/1\.1|Link:|# |## |&gt; ).*)$/gm,
      (m) => `<b>${m.replace(/<\/?b>/g, '')}</b>`,
    )

/** The report as an agent reads it. The hero shows this word for word. */
export function markdown(r0: Report): string {
  const r = whole(r0),
    h = host(r),
    n = r.axScore.points,
    bad = failing(r),
    by = (id: string) => r.checks.find((c) => c.id === id),
    c1 = (s: string) => '`' + s + '`',
    yn = (v?: string) => (v === 'pass' ? 'Yes:' : v === 'fail' ? 'No: ' : 'n/a:')
  return `# ${h} gets ${an(r.grade)} ${r.grade}

> ${sentence(r)}

${n} of ${r.axScore.max}. Checked ${when(r.verifiedAt)} with ${asked(r)} requests.${r.attested ? ' Signed.' : ''}

## The ten answers

${r.axScore.items.map((i) => `- ${yn(i.verdict)} ${(CHECKS.find((c) => c.id === i.id) || { q: i.title }).q}`).join('\n')}

## Is it telling the truth?

${HONEST.filter((c) => by(c.id))
  .map((c) => `- ${yn(by(c.id)?.verdict)} ${c.q}`)
  .join('\n')}

These add no points. One no caps the grade at a C.
${
  bad.length
    ? `
## To fix

${bad.map((c) => `- ${c.fix}\n  Saw: ${by(c.id)?.detail}`).join('\n')}
`
    : ''
}
## Check it yourself

Every request and answer is in the JSON.

${'```'}sh
curl -H 'accept: application/json' https://api.qa/${h}${LAUNCH.rejudge ? ' | npx autonomous-qa rejudge' : ''}
${'```'}

- Fingerprint: ${c1(stamp(r))}
${r.attestation ? `- Signed with: ${r.attestation.alg}\n- Key: ${c1(r.attestation.publicKey)}\n` : ''}- Checker: api.qa ${r.verifierVersion}${r.seed === undefined ? '' : `, seed ${r.seed}`}

## More

- [How the grade works](https://api.qa/how)
- [How to pass each check](https://api.qa/checks)
`
}

/** What the letter is printed with: the requests and answers it was judged from. */
export const micro = (r: Report) =>
  whole(r)
    .evidence.items.map(
      (e) => `${e.method} ${path(e.url)} ${e.status === null ? 'no answer' : e.status} ${(e.body || '').slice(0, 170)}`,
    )
    .join(' ')
    .replace(/[^\x20-\x7e]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 2600)
/** The shield in the middle of a seal, on its 25 x 25 grid: 2 inside it, 1 in the gap around it. Flat top, point down. */
const SHW: Record<number, number> = {
    6: 5,
    7: 5,
    8: 5,
    9: 5,
    10: 5,
    11: 5,
    12: 5,
    13: 4,
    14: 4,
    15: 3,
    16: 2,
    17: 1,
    18: 0,
  },
  inSh = (x: number, y: number) => Math.abs(x - 12) <= (SHW[y] ?? -1)
export const shield = (x: number, y: number) => {
  if (inSh(x, y)) return 2
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (inSh(x + i, y + j)) return 1
  return 0
}
/** The report's seal, small: a ring, a shield with a tick cut out of it, and the bits of its fingerprint in between. */
function stampSvg(h: string) {
  const N = 25,
    C = 12,
    T = ['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....']
  let ring = '',
    bits = '',
    sh = ''
  const q = (x: number, y: number) => `M${x} ${y}h1v1h-1z`
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const d = Math.hypot(x - C, y - C)
      if (d > 12.4) continue
      if (d > 11.3) {
        ring += q(x, y)
        continue
      }
      const s = shield(x, y)
      if (s === 2) {
        if ((T[y - 8] || '')[x - 9] !== '#') sh += q(x, y)
        continue
      }
      if (s || d > 10.4) continue
      const i = (y * 13 + Math.min(x, N - 1 - x)) % 256
      if ((parseInt(h[i >> 2] ?? '0', 16) >> (i & 3)) & 1) bits += q(x, y)
    }
  return `<svg class="gseal" viewBox="0 0 25 25" shape-rendering="crispEdges" aria-hidden="true"><path class="r" d="${ring}${sh}"/><path d="${bits}"/></svg>`
}
/** A grade on a card. The same one in the hero and at the top of a report. */
export function card(r0: Report, o: { hint?: boolean; go?: boolean } = {}): string {
  const r = whole(r0),
    h = host(r),
    n = r.axScore.points
  return `<article class="gcard pp" data-g="${esc(tone(r.grade))}"><header><span class="raw">api.qa/${esc(h)}</span><time datetime="${esc(r.verifiedAt)}">${esc(when(r.verifiedAt, true)).replace(/(, \d\d:.*)$/, '<span>$1</span>')}</time></header>
  <div class="gtop"><div class="gl" role="img" aria-label="Grade ${esc(r.grade)}" data-micro="${esc(micro(r))}"><b>${esc(r.grade)}</b></div><p class="gn"><b>${n}</b><span>of ${r.axScore.max}</span></p></div>
  <div class="cells" style="--c:${r.axScore.items.length || 10}">${r.axScore.items
    .map((i, k) => {
      const c = CHECKS.find((c) => c.id === i.id) || { q: i.title }
      return `<button type="button" class="${i.verdict}" data-k="${k}" aria-label="${k + 1}. ${esc(c.q)} ${WORD[i.verdict]}"><i>${k + 1}</i></button>`
    })
    .join('')}</div>
  <p class="gsay" aria-live="polite">${o.hint ? 'Each square is one question. Pick one to read it.' : esc(sentence(r))}</p>
  <div class="gft"><dl class="gfx"><div class="po"><dt>Checked</dt><dd>${esc(when(r.verifiedAt, true).split(',')[0])}</dd></div><div><dt>Fingerprint</dt><dd class="raw">${esc(stamp(r).slice(0, 16))}</dd></div><div class="do"><dt>${r.attestation ? 'Signed with' : 'Signed'}</dt><dd class="raw">${r.attestation ? esc(r.attestation.alg) : 'No'}</dd></div><div class="do"><dt>Requests</dt><dd>${asked(r)}</dd></div><div class="do"><dt>Checker</dt><dd>${esc(r.verifierVersion)}</dd></div></dl>${stampSvg(stamp(r))}</div>${o.go ? `<div class="gact">${goo('Read', 'The report', `href="${R(h)}"`, 'a')}</div>` : ''}</article>`
}
/** The answer curl gets, colored. */
export const answer = (r: Report) =>
  markdown(r)
    .trim()
    .split('\n')
    .map((l) => {
      const e = esc(l)
      if (/^#/.test(l)) return `<b>${e}</b>`
      if (/^&gt;/.test(e)) return `<span class="s">${e}</span>`
      const m = /^(- )(Yes:|No: )(.*)$/.exec(e)
      if (m) return `${m[1]}<em class="${m[2]!.startsWith('Y') ? 'y' : 'n'}">${m[2]}</em>${m[3]}`
      return e
    })
    .map((l) => `<span class="l">${l || ' '}</span>`)
    .join('')

// ---------- home
/** The plans. Each line is something the service does (../monitors.ts, ../self.ts), except the permanent address, which is still being built. */
interface Plan {
  name: string
  price: string
  per: string
  for: string
  gets: string[]
  command?: string
  go?: [text: string, href: string]
}
const mail = (subject: string) => `mailto:team@do.industries?subject=${encodeURIComponent(subject)}`
const PLANS: Plan[] = [
  {
    name: 'Public grade',
    price: '$0',
    per: '',
    for: 'For any public API.',
    gets: [
      'The grade and all ten answers',
      'What to fix, and how',
      'Signed, with the evidence inside',
      'No key and no account',
    ],
    command: 'curl https://api.qa/your-domain.com',
  },
  {
    name: 'Permanent report',
    price: '$5',
    per: '/ report',
    for: 'For a contract or a handover.',
    gets: [
      'A new run, right when you ask',
      'Its own address, which never changes',
      'The evidence stays with it',
      'Never costs more than the price shown',
    ],
    ...(LAUNCH.checkout
      ? { command: 'curl https://api.qa/offers/attested-run' }
      : { go: ['Email us for one', mail('A permanent report')] }),
  },
  {
    name: 'Monitoring',
    price: '$20',
    per: '/ month',
    for: 'For an API people depend on.',
    gets: [
      'Checks as often as every 5 minutes',
      'Alerts you when the grade drops',
      'Tracks uptime, speed and errors',
      'A timeline of your grades',
    ],
    go:
      LAUNCH.monitors && LAUNCH.checkout
        ? ['Set up monitoring', L('docs#monitor-it')]
        : ['Email us to set it up', mail('Monitoring')],
  },
]
const stubs = () =>
  `<ul class="stubs">${PLANS.map((p) => `<li class="stub"><h3>${p.name}</h3><p class="sf">${p.for}</p><p class="pr"><b>${p.price}</b>${p.per ? `<span>${p.per}</span>` : ''}</p><ul>${p.gets.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${p.go ? btn(p.go[0], `href="${p.go[1]}"`) : `<button class="btn raw" type="button" data-copy="${esc(p.command)}"><span>${esc(p.command!.replace('https://', ''))}</span></button>`}</li>`).join('')}</ul>`
export const USES = [
  ['pick', 'Before you connect', 'An agent choosing an API'],
  ['build', 'Before you say it’s done', 'A coding agent, as it builds'],
  ['ship', 'Before you ship', 'A deploy that stops itself'],
  ['tool', 'As a tool', 'Any agent that speaks MCP'],
]
export const WATCH = [
  ['The grade drops', 'gradeRegression'],
  ['Any answer changes', 'attestationChange'],
  ['It’s down too often', 'uptimeBelowPct'],
  ['It’s slower than you allow', 'latencyAboveMs'],
  ['Too many errors', 'errorRateAbove'],
]
const qs = (L0: (Question & { sb?: string })[], n0 = 0) =>
  L0.map(
    (c, i) =>
      `<li><a href="${L('checks/' + slugOf(c.id))}" data-i="${i + n0}"><span class="no">${n0 < 10 ? i + 1 : ''}</span><span class="tx"><strong class="q">${esc(c.q)}</strong><span class="sb">${esc(c.sb || c.yes)}</span></span><em class="stg">${n0 < 10 ? STAGES[GUIDE[c.id]!.stage] : 'Caps at a C'}</em>${use('go')}</a></li>`,
  ).join('')
const faq = (Q: [string, string][]) =>
  `<div class="faq">${Q.map(([q, a]) => `<details><summary><span class="q">${esc(q)}</span>${use('turn')}</summary><p>${inl(a)}</p></details>`).join('')}</div>`
/** The home page. `S` is a few real reports. The first one opens in the hero, and the first with something to fix is the example of a fix. */
export function home(S: Report[]): string {
  const r = whole(S[0]!),
    w = S.map(whole).find((x) => failing(x)[0]) ?? r,
    no = failing(w)[0],
    x = no && w.checks.find((c) => c.id === no.id),
    n = failing(w).length
  return `<main id="home" data-title="api.qa: can an agent use your API?">
<section class="hh dk down"><div class="glow" data-g="${esc(tone(r.grade))}" aria-hidden="true"></div><div class="wrap">
  <h1 id="start" tabindex="-1"><span>Can an agent</span> <span>use your API?</span></h1>
  <div class="hsub"><p><span class="do">Type a domain. We try it the way an AI agent would, with no key and no account, then grade it from A+&nbsp;to&nbsp;F.</span><span class="po">Type a domain. We try it the way an AI agent would, then grade it from A+&nbsp;to&nbsp;F.</span></p>${form('dom', 'The API’s domain').replace('class="run"', 'class="run big"').replace('<div class="field">', '<div class="field"><span aria-hidden="true">api.qa/</span>')}</div>
  <div class="slab" id="slab" data-rise><div class="stabs"><div role="tablist" aria-label="Real reports" id="st">${S.map((r, i) => `<button type="button" role="tab" aria-selected="${!i}" tabindex="${i ? -1 : 0}" aria-controls="sbody" data-d="${esc(host(r))}" data-g="${esc(tone(r.grade))}"><span>${esc(host(r))}</span><b>${esc(r.grade)}</b></button>`).join('')}</div></div>
    <div id="slab-c">${card(r, { go: true })}</div>
    <div class="gterm" id="sbody" role="tabpanel"><p class="gcmd"><code><i>$ </i>curl https://api.qa/<span id="slab-d">${esc(host(r))}</span></code><button class="btn cp" type="button" id="slab-copy"><span>Copy</span></button></p><pre id="slab-t" tabindex="0" aria-label="What an agent gets">${answer(r)}</pre><button class="gmore" type="button" id="slab-m" aria-expanded="false" aria-controls="slab-t">Show more</button><p class="gbar" id="slab-n"></p></div></div>
</div><canvas class="edge" aria-hidden="true"></canvas></section>
${sheet(
  'checks',
  'The checks',
  'Ten points',
  `${head('Ten <span class="nw">yes-or-no</span> questions.', 'They follow what an agent does: it finds you, reads you, uses you, pays you and decides whether to trust you. Each yes is one point.')}
  <div class="two"><ol class="qs" id="qs">${qs(CHECKS)}</ol><aside class="trace dk" id="trace" aria-hidden="true"><p class="lk"><span>How api.qa answers</span><span id="tr-b">1 of 10</span></p><pre id="tr"></pre></aside></div>
  <div class="acts">${btn('How to pass each one', `href="${L('checks')}"`)}</div>`,
)}
${sheet(
  'grades',
  'The grade',
  'From A+ to F',
  `${head('A lie costs more than a&nbsp;gap.', 'A missing answer costs you one point. A false one caps the grade at a C, because an agent has to be able to believe what it reads.')}
  <div class="gm"><div class="gm-l"><div class="stage" id="stage-hero" data-clip aria-hidden="true"></div><div class="gm-c" id="score" data-g="A+"><div class="s1"><span id="s-n">10 of 10</span><b id="s-g">A+</b></div><div class="meter" id="meter" role="slider" tabindex="0" aria-label="Points" aria-valuemin="0" aria-valuemax="10" aria-valuenow="10" aria-valuetext="10 of 10, grade A+">${'<i></i>'.repeat(10)}</div><div class="seg" role="radiogroup" aria-label="Is what it publishes true?" id="lie-t"><button type="button" role="radio" aria-checked="true" tabindex="0"><span>It’s all true</span></button><button type="button" role="radio" aria-checked="false" tabindex="-1"><span>One dead call</span></button></div></div></div>
  <ol class="lad" id="lad">${LADDER.map(([g, n, t]) => `<li data-g="${g}"><button type="button" data-n="${n.split('–').pop()}"><b>${g}</b><span class="n">${n}</span><span class="t">${esc(t)}</span></button></li>`).join('')}</ol></div>`,
  true,
)}
${
  no && x
    ? sheet(
        'fixes',
        'The fixes',
        'For your coding agent',
        `${head('Every no comes with a&nbsp;fix.', `This is ${n > 1 ? 'one that' : 'the one'} ${esc(host(w))} still has. The report shows what the checker saw, says what to change and writes the prompt for you.`)}
  <div class="fixx"><div class="fx1 card"><p class="fxq"><span class="q">${esc(no.q)}</span><em class="tagv bad">No</em></p><p class="fxs">${esc(no.no)}</p>${evidence(w, x).replace(/(<div class="ev">.*?<\/div>).*/s, '$1')}<dl class="kv"><div><dt>The checker said</dt><dd class="raw">${esc(x.detail.split(' (')[0])}</dd></div><div><dt>To fix it</dt><dd class="say">${esc(no.fix)}</dd></div></dl></div>${code('Paste into your coding agent', prompt(w))}</div>`,
      )
    : ''
}
${sheet(
  'proof',
  'The proof',
  'Signed',
  `${head('You can’t talk your way to an&nbsp;A.', 'Nothing of ours sits in your code, so nothing in your code can change the result. Try it: type over this report and watch the seal.')}
  <div class="forge"><div class="slip pp"><label class="sr" for="fg">A signed report you can edit</label><textarea id="fg" rows="7" spellcheck="false" autocomplete="off" autocapitalize="off"></textarea><div class="acts">${goo('Make it', 'An A+', 'id="fg-a"')}${btn('Put it back', 'id="fg-x"', 'button')}</div></div><div class="seal"><canvas id="fg-c" aria-hidden="true"></canvas><p id="fg-s" role="status">The seal matches.</p></div></div>
  <ul class="tricks fold6">${TRICKS.map(([a, b]) => `<li><details><summary><h3>${esc(a)}</h3>${use('turn')}</summary><p>${esc(b)}</p></details></li>`).join('')}</ul>`,
  true,
)}
${sheet(
  'use',
  'Where it goes',
  'One address',
  `${head('Four good moments to&nbsp;ask.', 'It’s one address. An agent can read it, a script can stop on it, and you can send it to someone.')}
  <div class="term dk" id="term"><div class="cmds" role="tablist" aria-label="When to use it">${USES.map(([k, a, b], i) => `<button type="button" role="tab" aria-controls="screen" aria-selected="${!i}" tabindex="${i ? -1 : 0}" data-k="${k}"><code>${a}</code><span>${b}</span></button>`).join('')}<p class="meta"></p></div><div class="screen" id="screen" role="tabpanel"><button class="btn cp" type="button"><span>Copy</span></button><pre></pre></div></div><div class="acts">${btn('Read the docs', `href="${L('docs')}"`)}</div>`,
)}
${sheet(
  'watch',
  'Monitoring',
  '$20 / month',
  `${head('Know the moment it&nbsp;slips.', 'An A today says nothing about next month. api.qa can check again on a schedule and tell you, or your agent, when something changes.')}
  <div class="wat"><ol class="wl">${WATCH.map(([a, b]) => `<li><span class="q">${a}</span><code>${b}</code></li>`).join('')}</ol><div class="wc">${LAUNCH.monitors ? `<div class="seg" role="radiogroup" aria-label="Show" id="wat-t"><button type="button" role="radio" aria-checked="true" tabindex="0"><span>You send</span></button><button type="button" role="radio" aria-checked="false" tabindex="-1"><span>You get</span></button></div><div class="snip dk" data-file="POST https://api.qa/monitors" id="wat-s"><button class="btn cp" type="button" data-copyme><span>Copy</span></button><pre>${paint(WATCH_SEND)}</pre></div><p class="fine">It can send to a webhook, Slack, PagerDuty or an agent.</p>` : `${code('Sent to your webhook', WATCH_GET)}<p class="fine">It can send to a webhook, Slack, PagerDuty or an agent.</p>`}</div></div>`,
  false,
  'tight',
)}
${sheet('pricing', 'Pricing', 'Free to grade', `${head('Grading is free.', 'Anyone can grade any API. You only pay to keep a report for good, or to have your API watched.')}${stubs()}<div class="acts">${btn('Compare them', `href="${L('pricing')}"`)}</div>`, false, 'tight')}
${sheet('asked', 'Questions', `${ASKED.length} answers`, `<div class="qa"><h2>Good things to&nbsp;ask.</h2>${faq(ASKED)}</div>`, false, 'tight')}
${end('What would an agent say about&nbsp;yours?', 'It takes a few seconds, and nobody has to sign up.', 'dom2')}
</main>`
}
export const WATCH_SEND =
  '{\n  "target": "https://your-domain.com",\n  "interval": 3600,\n  "alerts": {\n    "gradeRegression": true,\n    "uptimeBelowPct": 99,\n    "latencyAboveMs": 800,\n    "channels": [\n      { "type": "slack", "url": "https://hooks.slack.com/…" }\n    ]\n  }\n}'
export const WATCH_GET =
  '{\n  "$type": "api.qa/Alert",\n  "status": "firing",\n  "target": "https://your-domain.com",\n  "rule": "gradeRegression",\n  "actual": "C",\n  "threshold": "A",\n  "run": { "grade": "C", "digest": "…" },\n  "prior": { "grade": "A", "digest": "…" }\n}'
const end = (h: string, p: string, id: string) =>
  `<section class="end dk up down"><canvas class="edge up" aria-hidden="true"></canvas><div class="wrap"><h2>${h}</h2><div>${p ? `<p>${p}</p>` : ''}${form(id, 'An API’s domain')}</div></div><canvas class="edge" aria-hidden="true"></canvas></section>`

// ---------- a report
/** Requests a verdict was judged from, each with the start of its answer. */
/** Colors for an answer, by what it is: names are bright, values are amber. JSON, HTML, or markdown with its header lines. */
const V = '&quot;(?:(?!&quot;).)*(?:&quot;|$)'
function hue(t: string, type: string): string {
  const e = esc(t)
  if (/json/.test(type))
    return e.replace(
      new RegExp(`(${V})(\\s*:)|(${V})|(?<![\\w.&#])(-?\\d[\\d.]*|true|false|null)(?![\\w.;])`, 'gm'),
      (_m, k, c, v, n) => (k ? `<b>${k}</b>${c}` : `<i>${v || n}</i>`),
    )
  if (/html|xml/.test(type))
    return e.replace(
      /(&lt;[!/]?)([\w-]+)((?:(?!&gt;).)*)/g,
      (_m, o: string, n: string, rest: string) =>
        `${o}<b>${n}</b>${rest.replace(new RegExp(`(=)(${V})`, 'g'), '$1<i>$2</i>')}`,
    )
  let head = 0
  return e
    .split('\n')
    .map((l, k) => {
      if (l.trim() === '---') {
        if (!k) head = 1
        else if (head === 1) head = 2
        return l
      }
      if (head === 1)
        return l.replace(
          /^(\s*-?\s*[\w$@.-]+)(:\s*)(.*)$/,
          (_m, a: string, b: string, c: string) => `<b>${a}</b>${b}${c ? `<i>${c}</i>` : ''}`,
        )
      if (/^#{1,6} /.test(l)) return `<b>${l}</b>`
      return l.replace(/(`[^`]+`)|(\*\*[^*]+\*\*)|(\]\()([^)\s]+)/g, (_m, c, s, o, u) =>
        c ? `<i>${c}</i>` : s ? `<b>${s}</b>` : `${o}<i>${u}</i>`,
      )
    })
    .join('\n')
}
/** The start of an answer: whole lines, and a long one is cut between words. */
function start(t: string, type: string): string {
  if (/json/.test(type) && !/\n/.test(t.trim()))
    try {
      t = JSON.stringify(JSON.parse(t), null, 2)
    } catch {
      /* cut short, so it stays as it came */
    }
  const out: string[] = []
  let left = 620
  for (const l of t.trimEnd().split('\n')) {
    if (out.length === 12 || left <= 0) {
      out.push('…')
      break
    }
    if (l.length > left) {
      out.push(l.slice(0, left).replace(/\s+\S*$/, '') + ' …')
      break
    }
    out.push(l)
    left -= l.length + 1
  }
  return out.join('\n')
}
/** The first page is asked for in several ways, so each one says how. */
const AS: Record<string, string> = {
  'probe:root-as-agent': 'as an agent',
  'probe:root-as-agent-ua': 'as an agent that says its name',
  'probe:root-as-browser': 'as a browser',
  'probe:root-as-browser-navigate': 'as a person opening it',
  'probe:root-as-json': 'as JSON',
  'probe:root-as-markdown': 'as markdown',
}
function evidence(r: WholeReport, c: CheckResult): string {
  const seen = new Set<string>(),
    E: Evidence[] = (c.evidence ?? [])
      .flatMap((role) => r.evidence.items.find((e) => e.role === role) ?? [])
      .filter((e) => !seen.has(e.url + e.accept) && !!seen.add(e.url + e.accept))
      .slice(0, 3)
  return E.map((e) => {
    const type = (e.contentType || '').split(';')[0]!,
      ok = e.status !== null && ((e.status >= 200 && e.status < 300) || e.status === 402),
      body = start(e.body || '', type)
    return `<div class="ev"><p><b>${esc(e.method)}</b> ${esc(path(e.url))}${AS[e.role] ? ` <span>${AS[e.role]}</span>` : ''}<em class="${ok ? 'y' : 'n'}">${e.status === null ? 'No answer' : esc(e.status) + ' ' + esc(type)}</em></p>${body ? `<pre>${hue(body, type)}</pre>` : ''}</div>`
  }).join('')
}
const row = (
  r: WholeReport,
  c: Omit<Question, 'id'> & { id?: string },
  x: CheckResult,
  n: number | '',
  open: boolean,
) =>
  `<li class="rw" data-v="${x.verdict}"><details${open ? ' open' : ''}><summary>${n ? `<span class="no">${n}</span>` : ''}<span class="tx"><strong class="q">${esc(c.q)}</strong><span class="sb">${esc(x.verdict === 'pass' ? c.yes : x.verdict === 'fail' ? c.no : 'There was nothing here to check.')}</span></span><em class="tagv">${WORD[x.verdict]}</em>${use('turn')}</summary><div class="ex">${x.verdict === 'fail' ? `<p class="fx"><b>To fix it</b>${esc(c.fix)}</p>` : ''}${evidence(r, x)}<p class="raw nt">${esc(x.detail)}</p>${c.id && GUIDE[c.id] ? `<p><a class="tl" href="${L('checks/' + slugOf(c.id))}" aria-label="${x.verdict === 'fail' ? 'How to pass' : 'Learn more'}: ${esc(c.q)}">${x.verdict === 'fail' ? 'How to pass' : 'Learn more'}</a></p>` : ''}</div></details></li>`
/** The checks for things most APIs don't have, as the last row of the list. A kind that did run says how it went. */
const extra = (groups: [string, CheckResult[], string][], used: CheckResult[], skipped: number) => {
  const say = (X: CheckResult[]) => {
    const n = (v: string) => X.filter((c) => c.verdict === v).length,
      y = n('pass'),
      f = n('fail')
    return y + f
      ? [y && `${y} yes`, f && `${f} no`].filter(Boolean).join(', ')
      : `${X.length} ${X.length === 1 ? 'check' : 'checks'}`
  }
  return `<li class="rw" data-v="skip"><details><summary><span class="tx"><strong class="q">${used.length ? `${used.length} more ran, and ${skipped} didn’t apply` : `${skipped} more didn’t apply`}</strong><span class="sb">They’re for things most APIs don’t have. None of them changes the grade.</span></span><em class="tagv">Not used</em>${use('turn')}</summary><div class="ex"><ul class="kinds">${groups.map(([g, X, why]) => `<li><b>${esc(g)}</b><span>${esc(why)}</span><em>${say(X)}</em></li>`).join('')}</ul></div></details></li>`
}
const N10 = [
  'No',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
]
export function report(r0: Report, o: { same?: string } = {}): string {
  const r = whole(r0),
    max = r.axScore.max,
    num = (k: number) => N10[k] ?? String(k)
  const h = host(r),
    n = r.axScore.points,
    by = (id: string) => r.checks.find((c) => c.id === id),
    bad: ToFix[] = failing(r),
    size = h.length > 26 ? ' class="s"' : h.length > 16 ? ' class="m"' : ''
  const known = new Set(ALL.map((c) => c.id)),
    rest = r.checks.filter((c) => !known.has(c.id)),
    used = rest.filter((c) => c.verdict !== 'skip'),
    groups = MORE.map(([name, re, why]): [string, CheckResult[], string] => [
      name,
      rest.filter((c) => re.test(c.id)),
      why,
    ]).filter((g) => g[1].length)
  const honest = HONEST.flatMap((c): [Question, CheckResult][] => {
      const x = by(c.id)
      return x ? [[c, x]] : []
    }),
    none = honest.every((x) => x[1].verdict === 'skip'),
    okd = honest.filter((x) => x[1].verdict === 'pass').length
  const strip: [string, string, string][] = [
    ['The answers', `${n} of ${max}`, 'answers'],
    [
      'The truth',
      none ? 'Not enough to check' : r.gradeNotes.length ? 'Something’s false' : `${okd} of ${honest.length}`,
      'honest',
    ],
    ['To fix', bad.length ? String(bad.length) : 'Nothing', bad.length ? 'fixes' : 'answers'],
    ['The proof', r.attested ? 'Signed' : 'Not signed', 'signed'],
  ]
  return `<main id="report" class="rep" data-host="${esc(h)}" data-grade="${esc(r.grade)}" data-title="${esc(h)} gets ${an(r.grade)} ${esc(r.grade)} from api.qa">
<section class="rh dk down"><div class="glow" data-g="${esc(tone(r.grade))}" aria-hidden="true"></div><div class="wrap">
  <div class="rtop"><div class="rcopy"><p class="crumb"><a href="${H('top')}">api.qa</a><span>Report</span></p><h1 id="start" tabindex="-1"${size} style="--n:${Math.max(6, h.length)}">${esc(h).replace(/\./g, '<wbr>.')}</h1><p class="sn">${esc(sentence(r))}</p><div class="acts">${bad.length ? goo('Copy', 'The fixes', 'id="rp-fix"') : goo('Copy', 'The link', 'id="rp-link"')}${btn('Run it again', 'id="rp-again"', 'button')}</div>${o.same ? `<p class="fine own">${esc(o.same)}</p>` : ''}</div>${card(r, { hint: true })}</div>
  <ul class="strip" data-rise>${strip.map(([a, b, to]) => `<li><button type="button" data-to="${to}"><span>${a}</span><b>${esc(b)}</b></button></li>`).join('')}</ul>
</div><canvas class="edge" aria-hidden="true"></canvas></section>
${sheet(
  'answers',
  'The answers',
  `${n} of ${max}`,
  `<div class="head hx"><h2>${n >= max ? `${num(n)} yeses.` : n === 0 ? `${num(max)} noes.` : `${num(n)} ${n === 1 ? 'yes' : 'yeses'}, ${num(max - n).toLowerCase()} ${max - n === 1 ? 'no' : 'noes'}.`}</h2>${n > 0 && n < max ? `<div class="seg" role="radiogroup" aria-label="Show" id="rp-f"><button type="button" role="radio" aria-checked="true" tabindex="0"><span>All ${num(max).toLowerCase()}</span></button><button type="button" role="radio" aria-checked="false" tabindex="-1"><span>Only the noes</span></button></div>` : ''}</div>
  <ol class="rows" id="rp-l">${r.axScore.items.map((i, k) => row(r, CHECKS.find((c) => c.id === i.id) || { q: i.title, yes: '', no: '', fix: '' }, by(i.id)!, k + 1, i.verdict === 'fail' && n > 5)).join('')}</ol>`,
)}
${sheet(
  'honest',
  'The truth',
  'Worth no points',
  `${head(r.gradeNotes.length ? 'It says something that isn’t&nbsp;true.' : none ? 'Nothing to catch it&nbsp;out&nbsp;on.' : 'It does what it&nbsp;says.', r.gradeNotes.length ? 'These don’t add points. One no is enough to cap the grade at a C, because an agent has to be able to believe what it reads.' : none ? 'These compare what it claims with what it does. It doesn’t claim enough to compare.' : 'These don’t add points, but one no would have capped the grade at a C.')}
  <ol class="rows nn">${honest.map(([c, x]) => row(r, c, x, '', x.verdict === 'fail')).join('')}${rest.length ? extra(groups, used, rest.length - used.length) : ''}</ol>`,
  false,
  'tight',
)}
${
  bad.length
    ? sheet(
        'fixes',
        'The fixes',
        `${bad.length} to fix`,
        `${head(bad.length === 1 ? 'One thing to fix.' : `${N10[bad.length] || bad.length} things to fix.`, 'Paste this into the agent that works on your API. It has everything it needs.')}
  <div class="fixl">${`<div><ol class="todo">${bad.map((c) => `<li>${c.own ? '<div>' : `<a href="${L('checks/' + slugOf(c.id))}">`}<span class="q">${esc(c.q)}</span><span class="sb">${esc(c.fix)}</span>${c.own ? '</div>' : '</a>'}</li>`).join('')}</ol><div class="acts">${btn('Then run it again', 'data-again', 'button')}</div></div>`}<div class="snip prose" data-file="For your coding agent"><button class="btn cp" type="button" data-copyme><span>Copy</span></button><pre>${esc(prompt(r))}</pre></div></div>`,
        true,
      )
    : ''
}
${sheet(
  'signed',
  'The proof',
  r.attested ? 'Signed' : 'Not signed',
  `${head('Don’t take our word for&nbsp;it.', LAUNCH.rejudge ? 'The requests behind this grade, and the answers they got, are all in the report. Run the checks over them again and you’ll get the same grade.' : 'Every request behind this grade, and the answer it got, is in the report. Get all of it as JSON and look for yourself.')}
  <div class="proof"><div class="seal"><canvas id="rp-c" aria-hidden="true"></canvas><p>${r.attested ? 'This report’s own seal,<br>drawn from its fingerprint.' : 'This report isn’t signed. It ran on someone’s own machine.'}</p></div><div>${
    LAUNCH.rejudge
      ? `<button class="btn raw wide" type="button" data-copy="curl -H 'accept: application/json' https://api.qa/${esc(h)} | npx autonomous-qa rejudge"><span>curl -H 'accept: application/json' https://api.qa/${esc(h)} \\
  | npx autonomous-qa rejudge</span></button>`
      : `<button class="btn raw wide" type="button" data-copy="curl -H 'accept: application/json' https://api.qa/${esc(h)}"><span>curl -H 'accept: application/json' https://api.qa/${esc(h)}</span></button>`
  }
    <dl class="kv"><div><dt>Fingerprint</dt><dd class="raw">${esc(stamp(r))}</dd></div>${r.attestation ? `<div><dt>Signature</dt><dd class="raw">${esc(r.attestation.signature)}</dd></div><div><dt>Signed with</dt><dd class="raw">${esc(r.attestation.alg)}</dd></div><div><dt>Key</dt><dd class="raw">${esc(r.attestation.publicKey)}</dd></div>` : ''}${r.seed === undefined ? '' : `<div><dt>Random seed</dt><dd class="raw">${esc(r.seed)}</dd></div>`}<div><dt>Checker</dt><dd class="raw">api.qa ${esc(r.verifierVersion)}</dd></div></dl>
    <details class="rest reqs"><summary><span>What it asked for</span>${use('turn')}</summary><ol>${r.evidence.items.map((e) => `<li><b>${esc(e.method)}</b><span>${esc(path(e.url))}</span><em>${e.status === null ? 'None' : esc(e.status)}</em></li>`).join('')}</ol></details></div></div>`,
)}
${end('Grade another.', '', 'dom3')}
</main>`
}

/** The top of a report with nothing in it yet: the domain, and an empty card that says what's going on. The same field is behind it as behind a grade, in no grade's color. */
const empty = (h: string, say: string, acts: string, none = false, more = '') =>
  `<section class="rh dk down"><div class="glow" aria-hidden="true"></div><div class="wrap"><div class="rtop"><div class="rcopy"><p class="crumb"><a href="${H('top')}">api.qa</a><span>Report</span></p><h1 id="start" tabindex="-1"${h.length > 26 ? ' class="s"' : h.length > 16 ? ' class="m"' : ''} style="--n:${Math.max(6, h.length)}">${esc(h).replace(/\./g, '<wbr>.')}</h1><p class="sn">${esc(say)}</p>${acts ? `<div class="acts">${acts}</div>` : ''}${more}</div><article class="gcard pp wait${none ? ' none' : ''}"><header><span class="raw">api.qa/${esc(h)}</span></header><div class="gtop"><div class="gl"><b>?</b></div><p class="gn"><b>–</b><span>of ${CHECKS.length}</span></p></div><div class="cells">${'<i></i>'.repeat(CHECKS.length)}</div><p class="gsay">${none ? 'No report yet.' : 'The answers will be here in a moment.'}</p></article></div></div></section>`
/** What a browser shows while a check runs. The report takes its place on the same page.
 * The window under the words is the one the home page has: the command, then each request the check makes, as it makes it (site/js/wait.js). */
export const waiting = (h: string) =>
  `<main id="wait" class="rep">${empty(
    h,
    'We’re asking it what an agent would ask. It takes a few seconds.',
    '',
    false,
    `<div class="gterm asks"><p class="gcmd"><code><i>$ </i>curl https://api.qa/${esc(h)}</code></p><pre aria-label="What it has asked so far"></pre><p class="gbar"><span>Asking</span></p></div>`,
  )}</main>`
/** A domain with no report to show, and why. */
export const unanswered = (h: string, title: string, say: string, again = true) =>
  `<main id="page" class="rep" data-page="report" data-title="${esc(title)}: ${esc(h)}">${empty(h, say, again ? btn('Try it again', `href="/${encodeURIComponent(h)}"`) : '', true)}${end('Grade another.', '', 'dom3')}</main>`

// ---------- the other pages. Each is a title, a line and a list of blocks, so it can be read as a page or as markdown
const top = (p: Head, extra = '') =>
  `<section class="ph dk down"><div class="wrap"><p class="crumb"><a href="${H('top')}">api.qa</a>${(p.crumb || []).map(([t, u]) => (u ? `<a href="${L(u)}">${t}</a>` : `<span>${t}</span>`)).join('')}</p><div class="ph2"><h1 id="start" tabindex="-1"${p.h1.length > 34 ? ' class="m"' : ''}>${p.h1}</h1>${p.lead ? `<p>${inl(p.lead)}</p>` : ''}</div>${extra}</div><canvas class="edge" aria-hidden="true"></canvas></section>`
const wrap = (p: { id: string; title: string }, body: string) =>
  `<main id="page" data-page="${p.id}" data-title="${esc(p.title)}">${body}</main>`
const P: Kit = { esc, inl, code, form, stubs, faq, sheet, L, R }
/** A page other than the home page and the reports. `html` is its <main>, and `md` is the same page for an agent. */
export interface Page {
  id: string
  title: string
  lead: string
  html: string
  md: string
}
export function page(name: string): Page | null {
  if (name === 'lost')
    return { id: 'lost', title: LOST.title, lead: LOST.lead, html: wrap(LOST, LOST.html(P, top)), md: LOST.md }
  const [a = '', b] = name.split('/')
  if (a === 'checks' && !b) {
    const p = CHECKS_PAGE
    return {
      id: name,
      title: p.title,
      lead: p.lead,
      html: wrap(
        p,
        top(p) +
          `<section class="lt"><div class="wrap"><p class="rule"><span>For points</span><span>10</span></p><ol class="qs">${qs(CHECKS)}</ol><p class="rule r2"><span>For the truth</span><span>One no caps the grade at a C</span></p><ol class="qs nn">${qs(HONEST, 10)}</ol><p class="rule r2"><span>If you use it</span><span>No points</span></p><div class="also">${head('And a few more, for APIs that go further.', 'These only run when your files say you have the thing they check. They never add or take away points.')}<ul class="tricks">${p.more.map(([h, t]) => `<li><h3>${esc(h)}</h3><p>${esc(t)}</p></li>`).join('')}</ul></div></div></section>${end('See which ones you&nbsp;pass.', '', 'dom4')}`,
      ),
      md: `# ${p.h1.replace(/&nbsp;/g, ' ')}\n\n> ${p.lead}\n\n## For points\n\n${CHECKS.map((c, i) => `${i + 1}. [${c.q}](https://api.qa/checks/${slugOf(c.id)}): ${c.sb}`).join('\n')}\n\n## For the truth\n\nThese add no points. One no caps the grade at a C.\n\n${HONEST.map((c) => `- [${c.q}](https://api.qa/checks/${slugOf(c.id)})`).join('\n')}\n\n## If you use it\n\n${p.more.map(([h, t]) => `- ${h}: ${t}`).join('\n')}\n`,
    }
  }
  if (a === 'checks') {
    const i = ALL.findIndex((c) => slugOf(c.id) === b)
    if (i < 0) return null
    const c = ALL[i]!,
      g = GUIDE[c.id]!,
      s = CHECKS[i],
      truth = !s,
      prev = ALL[(i + ALL.length - 1) % ALL.length]!,
      next = ALL[(i + 1) % ALL.length]!,
      lead = s ? s.sb : c.yes
    const p: Head = {
      id: name,
      title: `${c.q} The api.qa checks`,
      h1: esc(c.q).replace(/ (\S+\?)$/, '&nbsp;$1'),
      lead,
      crumb: [['Checks', 'checks'], [truth ? 'For the truth' : `${i + 1} of 10`]],
    }
    const facts = `<dl class="pf"><div><dt>It asks for</dt><dd class="raw">${s ? esc(g.asks || s.ask.split('\n')[0]) : 'Calls you list'}</dd></div><div><dt>Worth</dt><dd>${truth ? 'No points' : 'One point'}</dd></div><div><dt>${truth ? 'A no costs' : 'So an agent can'}</dt><dd>${truth ? 'Anything above a C' : STAGES[g.stage]}</dd></div></dl>`
    const L2 = (h: string, X: string[]) =>
      `<div class="cb"><h2>${h}</h2><ul class="ls2">${X.map((x) => `<li>${inl(x)}</li>`).join('')}</ul></div>`
    return {
      id: name,
      title: p.title,
      lead,
      html: wrap(
        p,
        top(p, facts) +
          `<section class="lt"><div class="wrap cp2${g.file ? '' : ' solo'}"><div><div class="cb"><h2>Why it matters</h2>${g.why.map((x) => `<p>${inl(x)}</p>`).join('')}</div>${L2('You pass when', g.pass)}${L2('Where it goes wrong', g.miss)}${g.note ? `<div class="cb"><h2>Good to know</h2><p>${inl(g.note)}</p></div>` : ''}${truth ? `<div class="cb"><h2>To fix it</h2><p>${inl(c.fix)}</p></div>` : ''}</div>${g.file ? `<div class="cc"><h2 class="sr">Examples</h2>${code(`Start from this. ${g.file[0]}`, g.file[1])}${s ? code('How api.qa answers', s.ask + '\n\n' + s.ex.join('\n')) : ''}</div>` : ''}</div><div class="wrap"><nav class="pn" aria-label="More checks"><a href="${L('checks/' + slugOf(prev.id))}"><span>Before this</span><b class="q">${esc(prev.q)}</b></a><a href="${L('checks/' + slugOf(next.id))}"><span>Next</span><b class="q">${esc(next.q)}</b></a></nav></div></section>${end('See if you&nbsp;pass.', '', 'dom4')}`,
      ),
      md: `# ${c.q}\n\n> ${lead}\n\n${s ? `One point. It asks for: ${g.asks || s.ask.split('\n')[0]}` : 'Worth no points. A no caps the grade at a C.'}\n\n## Why it matters\n\n${g.why.join('\n\n')}\n\n## You pass when\n\n${g.pass.map((x) => '- ' + x).join('\n')}\n\n## Where it goes wrong\n\n${g.miss.map((x) => '- ' + x).join('\n')}\n${g.note ? `\n## Good to know\n\n${g.note}\n` : ''}${truth ? `\n## To fix it\n\n${c.fix}\n` : ''}${g.file ? `\n## Start from this\n\n${g.file[0]}\n\n\`\`\`\n${g.file[1]}\n\`\`\`\n` : ''}\n- Next: [${next.q}](https://api.qa/checks/${slugOf(next.id)})\n`,
    }
  }
  const p = b || !Object.hasOwn(PAGES, a) ? null : PAGES[a]
  if (!p) return null
  if (p.kind === 'doc') {
    const id = (s: { h: string }) =>
      s.h
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
    return {
      id: a,
      title: p.title,
      lead: p.lead,
      html: wrap(
        p,
        top(p) +
          `<section class="lt"><div class="wrap doc">${p.parts.length > 3 ? `<label class="tsel tocs"><select aria-label="Jump to a part of this page"><option>On this page</option>${p.parts.map((s) => `<option value="${id(s)}">${esc(s.h)}</option>`).join('')}</select></label>` : ''}<nav class="toc" aria-label="On this page"><p>On this page</p>${p.parts.map((s) => `<button type="button" data-to="${id(s)}">${esc(s.h)}</button>`).join('')}</nav><div class="dbody">${p.parts.map((s) => `<section class="dp" id="${id(s)}"><h2>${s.h}</h2>${s.b.map((x) => block(x, P)).join('')}</section>`).join('')}</div></div></section>${p.end ? end(p.end, '', 'dom4') : ''}`,
      ),
      md: `# ${p.md || p.h1}\n\n> ${p.lead}\n\n${p.parts.map((s) => `## ${s.h}\n\n${s.b.map(blockMd).join('\n\n')}`).join('\n\n')}\n`,
    }
  }
  return { id: a, title: p.title, lead: p.lead, html: wrap(p, p.html(P, top)), md: p.md }
}

// ---------- the frame
const NAV: [string, string][] = [
  ['Checks', 'checks'],
  ['How it works', 'how'],
  ['Docs', 'docs'],
  ['Pricing', 'pricing'],
]
export const nav = () => `<a class="skip" href="#start">Skip to the page</a>
<header id="nav"><div class="bar"><a class="logo" href="${H('top')}" aria-label="api.qa home">${logo}<span>api.qa</span></a>
  <nav aria-label="Main" id="menu"><a href="${R('apis.ax')}" data-at="report">Report</a>${NAV.map(([t, u]) => `<a href="${L(u)}" data-at="${u}">${t}</a>`).join('')}<div class="mth"><span id="mth-l">Theme</span><div class="seg" role="radiogroup" aria-labelledby="mth-l"><button type="button" role="radio" data-theme-to="light"><span>Light</span></button><button type="button" role="radio" data-theme-to="dark"><span>Dark</span></button></div></div></nav>
  <button id="theme" type="button" aria-label="Switch theme">${use('sun').replace('<svg', '<svg class="su"')}${use('moon').replace('<svg', '<svg class="mo"')}</button>
  <button id="view" type="button" role="switch" aria-checked="false" aria-label="Read this page as an agent does"><i aria-hidden="true"></i><span aria-hidden="true">Human</span><span aria-hidden="true">Agent</span></button>
  <button id="burger" type="button" aria-label="Menu" aria-expanded="false" aria-controls="menu"><i></i><i></i></button><span class="prog" id="prog" aria-hidden="true"></span></div></header>
<div id="glw" aria-hidden="true"><canvas id="gl"></canvas></div><canvas id="wipe" aria-hidden="true"></canvas>`
export const agent = `<main id="agent" hidden aria-label="This page as markdown"><div class="wrap"><div class="wire"><p><b>GET</b> <span id="wire-url"></span></p><p>Accept: */*</p><p><b>200</b> text/markdown; charset=utf-8</p><p id="weight"></p></div><button class="btn ink" type="button" id="mdcopy"><span>Copy the whole page</span></button><div id="md" class="md"></div></div></main>`
export const footer =
  () => `<footer><div class="wrap"><div class="cols"><div class="brand"><p class="lock">${logo}<b>api.qa</b></p><p>Grades for APIs. Ten checks, run from the outside, the way an agent would.</p></div>
  <nav aria-label="Product"><h3>Product</h3><a href="${L('checks')}">The checks</a><a href="${L('how')}">How it works</a><a href="${L('docs')}">Docs</a><a href="${L('pricing')}">Pricing</a></nav>
  <nav aria-label="Reports"><h3>Reports</h3><a href="${R('api.qa')}">Our own grade</a><a href="${R('apis.ax')}">apis.ax</a><a href="${R('example.com')}">example.com</a></nav>
  <nav aria-label="Machines"><h3>Machines</h3><a href="https://api.qa/llms.txt">llms.txt</a><a href="https://api.qa/.well-known/agents.json">agents.json</a><a href="https://api.qa/openapi.json">OpenAPI</a><a href="https://github.com/dot-do/api.qa">GitHub</a><a href="https://www.npmjs.com/package/autonomous-qa">npm</a></nav>
  <nav aria-label="Family"><h3>Family</h3><a href="https://apis.ax">apis.ax</a><a href="https://apps.ax">apps.ax</a><a href="https://page.ax">page.ax</a></nav></div>
  <p class="base"><span>© 2026 Do Industries, Inc.</span><a href="${L('legal')}">Terms and privacy</a></p></div><canvas class="edge last foot" aria-hidden="true"></canvas></footer>`
