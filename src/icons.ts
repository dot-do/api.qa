/**
 * Icons — sourced from maintained libraries, never hand-authored.
 *
 * RULE: no glyph path data is written by hand anywhere in this repo. Icons come
 * from `lucide-static` (SVG strings, MIT). If an icon is needed and Lucide has
 * it, import it; do not paste a `<path d="…">`. The site's own icons are in one
 * sprite, in src/site/pages.ts.
 *
 * The package declares `sideEffects: false` and is consumed through named
 * imports, so esbuild keeps only the glyphs actually referenced. Keep using
 * named top-level imports for that reason.
 *
 * Everything is re-wrapped rather than emitted as-shipped: the upstream strings
 * carry their own class, width, height and stroke-width.
 */

import { ShieldCheck } from 'lucide-static'

/**
 * Take the children of an upstream `<svg>` string and drop its opening tag, so
 * we can re-wrap with our own attributes. Index-based rather than a regex: the
 * opening tag is multi-line and attribute order is not ours to depend on.
 */
export function inner(svg: string): string {
  const openEnd = svg.indexOf('>')
  const closeStart = svg.lastIndexOf('</svg>')
  if (openEnd < 0 || closeStart < 0) return ''
  return svg.slice(openEnd + 1, closeStart).trim().replace(/\s+/g, ' ')
}

const SHIELD_CHECK_INNER = inner(ShieldCheck)

/**
 * Standalone seal document for `/favicon.svg`. It's self-contained: a favicon has no
 * cascade to inherit `currentColor` or an `em` size from, so the color is
 * resolved to a literal here and the box is explicit.
 */
export function sealDocument(opts: { size: number; color: string; background?: string; pad?: number }): string {
  const { size, color, background, pad = 3 } = opts
  const box = 24 + pad * 2
  const bg = background
    ? `<rect width="${box}" height="${box}" rx="${box * 0.22}" fill="${background}"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${box} ${box}" fill="none">${bg}<g transform="translate(${pad} ${pad})" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none">${SHIELD_CHECK_INNER}</g></svg>`
}
