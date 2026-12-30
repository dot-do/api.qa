/**
 * share.ts: the picture that shows up when someone shares a link. One drawing
 * for the site and one for a report, filled in from the report itself. This
 * makes an SVG; ./png.ts turns it into the PNG that chat apps want.
 *
 * It's the top of a report page: the grade on a card, in front of a sheet of
 * characters in the grade's color.
 */
import { logoAt } from '../icons.js'
import { host, sentence, whole, type Report } from './checks.js'
import { micro } from './pages.js'

const W = 1200,
  H = 630,
  BONE = '#EFEEE9',
  COAL = '#1C1C1C',
  INK = '#232323',
  MUTED = '#A5A49E'
/** Deep, middle, bright. The same three as the sheet behind a grade on the site (site/js/field.js). */
const RAMP: Record<string, [string, string, string]> = {
  'A+': ['#04302A', '#0B7F63', '#7CF2BE'],
  A: ['#07301F', '#137D48', '#8FF0A6'],
  B: ['#222E0B', '#5F8420', '#D3F290'],
  C: ['#38240A', '#A96A0E', '#FFD27C'],
  D: ['#3C1A0A', '#B5480F', '#FFB083'],
  F: ['#380D0D', '#AF2A29', '#FF9C92'],
}
/** The letter and the squares on the card: --g-*, --pass, --fail and --soft in site/css/kit.css. */
const GRADE: Record<string, string> = {
  'A+': '#007A41',
  A: '#0B7C39',
  B: '#577B16',
  C: '#9D6100',
  D: '#BB4800',
  F: '#C92A28',
}
const YES = '#007944',
  NO = '#C92A28',
  NONE = '#DDDDDA'

const esc = (s: unknown): string =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const hash = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const noise = (x: number, y: number): number => {
  const i = Math.floor(x),
    j = Math.floor(y),
    f = x - i,
    g = y - j,
    u = f * f * (3 - 2 * f),
    v = g * g * (3 - 2 * g),
    mix = (a: number, b: number, t: number) => a + (b - a) * t
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}
/** How wide Geist sets a line, in ems, near enough to choose a size with. */
const EM: Record<string, number> = {
  i: 0.27,
  l: 0.3,
  j: 0.31,
  r: 0.41,
  f: 0.43,
  t: 0.43,
  '1': 0.43,
  '.': 0.23,
  '-': 0.42,
  ' ': 0.25,
  m: 0.89,
  w: 0.84,
  "'": 0.25,
  '’': 0.25,
  ',': 0.23,
  I: 0.3,
  W: 0.99,
  M: 0.87,
}
const wide = (s: string, size: number, tracking = 0): number =>
  [...s].reduce((n, c) => n + (EM[c] ?? (/[A-Z]/.test(c) ? 0.7 : 0.61)) + tracking, 0) * size
const wrap = (s: string, size: number, max: number): string[] => {
  const out = ['']
  for (const w of s.split(' ')) {
    const last = out[out.length - 1]!,
      t = last ? `${last} ${w}` : w
    if (!last || wide(t, size, -0.02) <= max) out[out.length - 1] = t
    else out.push(w)
  }
  return out
}
const type = (
  s: string,
  x: number,
  y: number,
  size: number,
  fill: string,
  o: { weight?: number; mono?: boolean; tracking?: number; anchor?: string } = {},
): string =>
  `<text x="${x}" y="${y}" font-family="${o.mono ? 'Geist Mono' : 'Geist'}" font-weight="${o.weight ?? 500}" font-size="${size}" letter-spacing="${((o.tracking ?? (o.mono ? 0 : -0.03)) * size).toFixed(2)}" fill="${fill}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}>${esc(s)}</text>`

/** The sheet of characters. It rises from the bottom right, set in the words the grade was judged from. */
function sheet(words: string, [deep, middle, bright]: [string, string, string], from = 0.5): string {
  const cw = 15,
    ch = 25,
    cols = Math.ceil(W / cw),
    rows = Math.ceil(H / ch),
    text = words.replace(/\s+/g, ' ') || 'api.qa ',
    blocks: string[] = [],
    letters: Record<string, string[]> = {}
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const u = x / cols,
        v = y / rows,
        n = noise(u * 5.2 + 3, v * 3.4) * 0.6 + noise(u * 13, v * 9 + 7) * 0.4
      const h = (u - from) * 1.5 + (v - 0.55) * 0.5 + (n - 0.5) * 0.62
      if (h <= 0.02) continue
      const a = Math.min(1, h * 1.5)
      blocks.push(
        `<rect x="${x * cw}" y="${y * ch}" width="${cw + 0.5}" height="${ch + 0.5}" fill="${a > 0.52 ? middle : deep}" fill-opacity="${(a > 0.52 ? 0.35 + a * 0.6 : 0.35 + a).toFixed(2)}"/>`,
      )
      const c = text[(x + y * 83) % text.length]!
      if (c === ' ' || hash(x * 1.7, y) < 0.3) continue
      const o = Math.min(0.9, 0.12 + a * 0.6 * (0.5 + hash(x, y))).toFixed(1)
      ;(letters[o] ??= []).push(`<tspan x="${x * cw + 3}" y="${y * ch + 18}">${esc(c)}</tspan>`)
    }
  return (
    blocks.join('') +
    Object.entries(letters)
      .map(
        ([o, t]) =>
          `<text font-family="Geist Mono" font-weight="500" font-size="15" fill="${bright}" fill-opacity="${o}">${t.join('')}</text>`,
      )
      .join('')
  )
}
const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${COAL}"/>${body}</svg>`

/** Where Geist's ink starts and ends in each letter of a grade, and how far it moves along, in ems. */
const EDGES: Record<string, [start: number, end: number, step: number]> = {
  A: [0.019, 0.69, 0.709],
  B: [0.08, 0.641, 0.695],
  C: [0.043, 0.686, 0.724],
  D: [0.08, 0.669, 0.708],
  F: [0.08, 0.555, 0.6],
  '+': [0.04, 0.526, 0.566],
  '-': [0.039, 0.379, 0.418],
}
const TIGHT = -0.06
/**
 * A grade printed over with the requests and answers it was judged from, the way
 * it is on the page. Its ink is centered on `cx`, `cy`: a letter's own spacing is
 * uneven, so centering that would leave an F or a C to one side.
 */
function letter(grade: string, words: string, cx: number, cy: number, height: number, color: string): string {
  const size = height / 0.71,
    base = cy + height / 2,
    lh = 11.5,
    text = words || 'api.qa ',
    n = 76
  const edges = [...grade].map((c) => EDGES[c] ?? EDGES.A!),
    start = edges[0]![0],
    end = edges.slice(0, -1).reduce((w, e) => w + e[2] + TIGHT, 0) + edges[edges.length - 1]![1]
  const x = cx - ((start + end) / 2) * size,
    left = x + start * size
  const lines = Array.from(
    { length: Math.ceil(height / lh) + 1 },
    (_, i) =>
      `<text x="${left.toFixed(1)}" y="${(base - height + 8 + i * lh).toFixed(1)}" font-family="Geist Mono" font-weight="500" font-size="8.4" fill="${BONE}" fill-opacity="${(0.42 + hash(i, 3) * 0.2).toFixed(2)}">${esc((text + text).slice((i * n) % text.length, ((i * n) % text.length) + n))}</text>`,
  ).join('')
  const glyph = `<text x="${x.toFixed(1)}" y="${base}" font-family="Geist" font-weight="600" font-size="${size.toFixed(1)}" letter-spacing="${(TIGHT * size).toFixed(1)}"`
  return `<clipPath id="g">${glyph}>${esc(grade)}</text></clipPath>${glyph} fill="${color}">${esc(grade)}</text><g clip-path="url(#g)">${lines}</g>`
}

/** The logo and the name, top left. */
const name = (x: number): string =>
  logoAt(x, 71, 4, BONE, '#48CD91') + type('api.qa', x + 60, 107, 34, BONE, { weight: 600 })

/** The picture for a report. */
export function gradeImage(report: Report): string {
  const r = whole(report),
    h = host(r),
    key = r.grade in RAMP ? r.grade : r.grade.slice(0, 1),
    ramp = RAMP[key] ?? RAMP.F!,
    color = GRADE[key] ?? GRADE.F!,
    words = micro(r)
  const left = 72,
    room = 560
  // The domain as big as it goes: on one line, or broken at the dot that keeps it biggest.
  const fit = (L: string[]) => Math.min(...L.map((l) => room / wide(l, 1, -0.045)))
  const broken = [...h]
    .flatMap((c, i) => (c === '.' && i ? [[h.slice(0, i), h.slice(i)]] : []))
    .sort((a, b) => fit(b) - fit(a))[0]
  const lines = fit([h]) < 62 && broken ? broken : [h],
    size = Math.min(lines.length > 1 ? 74 : 104, fit(lines))
  const say = wrap(sentence(r), 29, room - 10).slice(0, 4),
    gap = 38,
    block = lines.length * size * 0.98 + 26 + say.length * gap,
    top = Math.max(150, 330 - block / 2)
  const card = { x: 712, y: 64, w: 424, h: 502 },
    cx = card.x + 32,
    cw = card.w - 64,
    items = r.axScore.items,
    k = items.length || 10,
    sq = (cw - (k - 1) * 4) / k
  const tall = r.grade.length > 1 ? 212 : 268,
    date = new Date(r.verifiedAt).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    })
  return svg(
    sheet(words, ramp, 0.56) +
      name(left) +
      lines
        .map((l, i) =>
          type(l, left - size * 0.05, top + size * 0.8 + i * size * 0.98, size, BONE, {
            weight: 600,
            tracking: -0.045,
          }),
        )
        .join('') +
      say
        .map((l, i) =>
          type(l, left, top + lines.length * size * 0.98 + 44 + i * gap, 29, '#D5D4CE', { tracking: -0.02 }),
        )
        .join('') +
      type(`curl https://api.qa/${h.length > 30 ? `${h.slice(0, 29)}…` : h}`, left, 562, 20, MUTED, { mono: true }) +
      `<rect x="${card.x}" y="${card.y}" width="${card.w}" height="${card.h}" rx="10" fill="${BONE}"/>` +
      letter(r.grade, words, card.x + card.w / 2, card.y + 362 / 2, tall, color) +
      items
        .map(
          (i, n) =>
            `<rect x="${(cx + n * (sq + 4)).toFixed(1)}" y="${card.y + 362}" width="${sq.toFixed(1)}" height="46" rx="4" fill="${i.verdict === 'pass' ? YES : i.verdict === 'fail' ? NO : NONE}"/>`,
        )
        .join('') +
      type(`${r.axScore.points} of ${r.axScore.max}`, cx, card.y + 462, 34, INK, { weight: 600 }) +
      type(date, card.x + card.w - 32, card.y + 460, 19, '#6C6B66', { mono: true, anchor: 'end' }),
  )
}

/** The picture for every other page. */
export function homeImage(): string {
  const words =
    'GET / GET /llms.txt GET /.well-known/agents.json GET /icp.json GET /openapi.json 200 text/markdown 402 application/json Accept: */* '
  const line = (s: string, y: number): string => type(s, 66, y, 134, BONE, { weight: 600, tracking: -0.05 })
  return svg(sheet(words, RAMP['A+']!, 0.6) + name(72) + line('Can an agent', 428) + line('use your API?', 558))
}
