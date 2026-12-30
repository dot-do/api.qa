#!/usr/bin/env node
/**
 * Draw the PNG icons and write them, as base64, to src/assets.ts.
 *
 *   node scripts/gen-assets.mjs
 *
 *   - apple-touch-icon.png  180x180, the phone's home screen
 *   - favicon.ico           32x32, for a browser with no SVG tab icons (it's a
 *                           PNG, and browsers accept that under .ico)
 *
 * They're inlined because a Worker has no filesystem, and committed, so a normal
 * build doesn't run this. Run it again when the logo in src/icons.ts changes.
 * Share images aren't here: the Worker draws those (src/site/share.ts).
 */
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
await initWasm(readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')))
const built = await build({ entryPoints: [join(root, 'src/icons.ts')], bundle: true, format: 'esm', write: false })
const { tile } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`
)
const png = (svg) => Buffer.from(new Resvg(svg).render().asPng())

const apple = png(tile(180, 11))
const ico = png(tile(32, 2, 7))
if (process.env.ASSET_OUT) {
  writeFileSync(join(process.env.ASSET_OUT, 'apple-touch-icon.png'), apple)
  writeFileSync(join(process.env.ASSET_OUT, 'favicon.png'), ico)
}

writeFileSync(
  join(root, 'src/assets.ts'),
  `/**
 * GENERATED FILE: do not edit by hand.
 * Regenerate with: node scripts/gen-assets.mjs
 *
 * The logo in src/icons.ts as PNGs, inlined because a Worker has no filesystem.
 */

/** 180x180 iOS home-screen icon. */
export const APPLE_TOUCH_ICON_PNG_BASE64 = '${apple.toString('base64')}'

/** 32x32 legacy favicon (PNG bytes; every current browser accepts this). */
export const FAVICON_PNG_BASE64 = '${ico.toString('base64')}'

/** Decode a base64 asset into bytes a Response can stream. */
export function assetBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
`,
)
console.log(`apple-touch-icon ${apple.length} bytes, favicon ${ico.length} bytes`)
