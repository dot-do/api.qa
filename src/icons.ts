/**
 * Icons and the logo.
 *
 * RULE: no icon is drawn by hand anywhere in this repo. Icons come from
 * `lucide-static` (SVG strings, MIT), through named imports so esbuild keeps
 * only the ones that are used. The site's are in one sprite, in
 * src/site/pages.ts.
 *
 * The logo is the one exception. Every surface takes it from here, and its shape
 * stays as it is.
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

/** The logo is 10 squares wide and 11 high. `x` and `y` are where it starts in its own drawing, and `square` is the size of one. */
const LOGO = {
  x: 100,
  y: 50,
  square: 100,
  shield:
    'm500.02 150h199.97v99.984h200.02v100.03h99.984v349.97h-99.984v150h-99.984v100.03h-150v99.984h-100.03v-99.984h-150v-100.03h-99.984v-150h-99.984v-349.97h99.984v-100.03h200.02zm0 0h-200.02v99.984h-200.02v450h100.03v150h99.984v100.03h99.984v99.984h150v99.984h100.03v-99.984h150v-99.984h99.984v-100.03h99.984v-150h100.03v-450h-200.02v-99.984h-200.02v-99.984h-199.97z',
  check:
    'm500.02 650.02h-100.03v-100.03h100.03zm99.984 0v99.984h-99.984v-99.984zm99.984-100.03h-99.984v100.03h99.984zm0 0v-99.984h100.03v99.984z',
}
const drawn = (shield: string, check: string): string =>
  `<path ${shield} fill-rule="evenodd" d="${LOGO.shield}"/><path ${check} d="${LOGO.check}"/>`

/** The logo inside a page. site/css/kit.css sets its size and colors. */
export const logo = `<svg class="mark" viewBox="${LOGO.x} ${LOGO.y} ${LOGO.square * 10} ${LOGO.square * 11}" aria-hidden="true">${drawn('class="sh"', 'class="ck"')}</svg>`

/** The logo inside another drawing, with squares `size` units wide and its top left corner at `x`, `y`. */
export const logoAt = (x: number, y: number, size: number, shield: string, check: string): string =>
  `<g transform="translate(${x} ${y}) scale(${size / LOGO.square}) translate(${-LOGO.x} ${-LOGO.y})">${drawn(`fill="${shield}"`, `fill="${check}"`)}</g>`

/** The browser tab. It follows the browser's own light or dark mode. */
export const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO.x - LOGO.square / 2} ${LOGO.y} ${LOGO.square * 11} ${LOGO.square * 11}"><style>.sh{fill:#232323}.ck{fill:#007A41}@media(prefers-color-scheme:dark){.sh{fill:#EFEEE9}.ck{fill:#48CD91}}</style>${drawn('class="sh"', 'class="ck"')}</svg>`

/**
 * The logo on a dark tile, for places that don't follow light and dark mode:
 * the phone's home screen, and browsers with no SVG tab icons. The squares are
 * a whole number of pixels, so it's sharp. scripts/gen-assets.mjs turns these
 * into the PNGs in ./assets.ts.
 */
export function tile(size: number, square: number, radius = 0): string {
  const at = (n: number): number => Math.round((size - n * square) / 2)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#1C1C1C"/>${logoAt(at(10), at(11), square, '#EFEEE9', '#48CD91')}</svg>`
}
