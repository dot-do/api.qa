#!/usr/bin/env node
/**
 * Generate the brand raster assets and emit them as a TypeScript module.
 *
 *   node scripts/gen-assets.mjs
 *
 * Produces `src/assets.ts` containing base64 payloads for:
 *   - apple-touch-icon.png  180x180
 *   - favicon.ico           32x32 (PNG bytes; browsers accept PNG under .ico)
 *
 * The Worker has no filesystem and no image pipeline, so these are inlined as
 * data. They are committed, so a normal build does NOT run this — rerun it only
 * when the mark, the tokens, or the card copy change.
 *
 * The two colors are read out of src/worker.ts, where the SVG favicon uses them,
 * so the PNG icons can't end up on a different ground. Share images aren't here:
 * the Worker draws those from each report (src/site/share.ts).
 *
 * Requires Google Chrome. Set CHROME=/path/to/chrome to override.
 */

import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ShieldCheck } from 'lucide-static'

const CHROME =
  process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

if (!existsSync(CHROME)) {
  console.error(`\nChrome not found at:\n  ${CHROME}\nSet CHROME=/path/to/chrome and rerun.\n`)
  process.exit(1)
}

// --- the two colors, read from where the SVG favicon keeps them ------------

const workerSrc = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8')
function color(name) {
  const m = workerSrc.match(new RegExp(`export const ${name} = '([^']+)'`))
  if (!m) throw new Error(`${name} not found in src/worker.ts`)
  return m[1]
}
const T = { paper: color('FAVICON_GROUND'), teal: color('FAVICON_MARK') }

/** Children of the lucide SVG, minus its own opening tag. */
function inner(svg) {
  const a = svg.indexOf('>'), b = svg.lastIndexOf('</svg>')
  return svg.slice(a + 1, b).trim().replace(/\s+/g, ' ')
}
const SEAL = inner(ShieldCheck)

function seal(size, color, strokeWidth = 2) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${SEAL}</svg>`
}

/** Square app icon: the mark on the dark UI ground. */
function iconHtml(size) {
  const pad = Math.round(size * 0.2)
  return `<!doctype html><meta charset="utf-8">
<style>*{box-sizing:border-box;margin:0}
  body{width:${size}px;height:${size}px;background:${T.paper};
    display:grid;place-items:center;overflow:hidden}</style>
<div>${seal(size - pad * 2, T.teal, 2.2)}</div>`
}

// --- render ----------------------------------------------------------------
const tmp = mkdtempSync(join(tmpdir(), 'apiqa-assets-'))

function shot(html, name, w, h) {
  const htmlPath = join(tmp, `${name}.html`)
  const pngPath = join(tmp, `${name}.png`)
  writeFileSync(htmlPath, html)
  execFileSync(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--window-size=${w},${h}`,
    `--screenshot=${pngPath}`,
    `file://${htmlPath}`,
  ], { stdio: 'pipe' })
  const bytes = readFileSync(pngPath)
  console.log(`  ${name}.png  ${w}x${h}  ${(bytes.length / 1024).toFixed(1)} KB`)
  if (process.env.ASSET_OUT) writeFileSync(join(process.env.ASSET_OUT, `${name}.png`), bytes)
  return bytes.toString('base64')
}

console.log('\nrendering via Chrome:')
const apple = shot(iconHtml(180), 'apple-touch-icon', 180, 180)
const ico = shot(iconHtml(32), 'favicon', 32, 32)

const out = `/**
 * GENERATED FILE — do not edit by hand.
 * Regenerate with: node scripts/gen-assets.mjs
 *
 * Base64 raster brand assets, inlined because a Worker has no filesystem.
 * Rendered by Chrome in the SVG favicon's two colors; the seal
 * glyph originates from \`lucide-static\`, the same source \`src/icons.ts\` uses.
 */

/** 180x180 iOS home-screen icon. */
export const APPLE_TOUCH_ICON_PNG_BASE64 = '${apple}'

/** 32x32 legacy favicon (PNG bytes; every current browser accepts this). */
export const FAVICON_PNG_BASE64 = '${ico}'

/** Decode a base64 asset into bytes a Response can stream. */
export function assetBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
`

writeFileSync(new URL('../src/assets.ts', import.meta.url), out)
console.log(`\nwrote src/assets.ts (${(out.length / 1024).toFixed(1)} KB source)`)
