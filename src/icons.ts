/**
 * Icons and the logo.
 *
 * RULE: no icon is drawn by hand anywhere in this repo. Icons come from
 * `lucide-static` (SVG strings, MIT), through named imports so esbuild keeps
 * only the ones that are used. The site's are in one sprite, in
 * src/site/pages.ts.
 *
 * The logo is the one exception, and it's below. Every surface takes it from
 * here.
 */

/**
 * Take the children of an upstream `<svg>` string and drop its opening tag, so
 * we can re-wrap with our own attributes. Index-based rather than a regex: the
 * opening tag is multi-line and attribute order is not ours to depend on.
 */
export function inner(svg: string): string {
  const openEnd = svg.indexOf('>')
  const closeStart = svg.lastIndexOf('</svg>')
  if (openEnd < 0 || closeStart < 0) return ''
  return svg
    .slice(openEnd + 1, closeStart)
    .trim()
    .replace(/\s+/g, ' ')
}

/**
 * The logo, square by square: a shield with a check in it. `#` is the shield and
 * `+` is the check. The squares meet at their corners, like the X in the apis.ax
 * logo.
 */
const LOGO = [
  '....###....',
  '..##...##..',
  '##.......##',
  '#.........#',
  '#......+..#',
  '#.....+...#',
  '#..+.+....#',
  '.#..+....#.',
  '..#.....#..',
  '...#...#...',
  '....#.#....',
  '.....#.....',
]
const W = LOGO[0]!.length,
  H = LOGO.length
const squares = (mark: string): string =>
  LOGO.flatMap((row, y) => [...row].map((c, x) => (c === mark ? `M${x} ${y}h1v1h-1z` : ''))).join('')
const drawn = (shield: string, check: string): string =>
  `<path ${shield} d="${squares('#')}"/><path ${check} d="${squares('+')}"/>`

/** The logo inside a page. site/css/kit.css sets its size and colors. */
export const logo = `<svg class="mark" viewBox="0 0 ${W} ${H}" aria-hidden="true">${drawn('class="sh"', 'class="ck"')}</svg>`

/** The logo inside another drawing, with squares `size` units wide and its top left corner at `x`, `y`. */
export const logoAt = (x: number, y: number, size: number, shield: string, check: string): string =>
  `<g transform="translate(${x} ${y}) scale(${size})">${drawn(`fill="${shield}"`, `fill="${check}"`)}</g>`

/** The browser tab. It follows the browser's own light or dark mode. */
export const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(W - H) / 2} 0 ${H} ${H}"><style>.sh{fill:#232323}.ck{fill:#007A41}@media(prefers-color-scheme:dark){.sh{fill:#EFEEE9}.ck{fill:#48CD91}}</style>${drawn('class="sh"', 'class="ck"')}</svg>`

/**
 * The logo on a dark tile, for places that don't follow light and dark mode:
 * the phone's home screen, and browsers with no SVG tab icons. The squares are
 * a whole number of pixels, so it's sharp. scripts/gen-assets.mjs turns these
 * into the PNGs in ./assets.ts.
 */
export function tile(size: number, square: number, radius = 0): string {
  const at = (n: number): number => Math.round((size - n * square) / 2)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#1C1C1C"/>${logoAt(at(W), at(H), square, '#EFEEE9', '#48CD91')}</svg>`
}
