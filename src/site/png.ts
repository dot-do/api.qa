/**
 * png.ts: turns a share image's SVG into a PNG, with resvg. Only src/entry.ts
 * imports it: a .wasm and .ttf import is something wrangler understands and
 * vitest doesn't.
 */
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import wasm from '@resvg/resvg-wasm/index_bg.wasm'
import geist500 from '../../site/fonts/geist-500.ttf'
import geist600 from '../../site/fonts/geist-600.ttf'
import mono500 from '../../site/fonts/geist-mono-500.ttf'

let started: Promise<void> | undefined
/** Once per isolate. A failed start is forgotten, so the next request tries again. */
const start = (): Promise<void> =>
  (started ??= initWasm(wasm).catch((err: unknown) => {
    if (/already/i.test(String(err))) return
    started = undefined
    throw err
  }))

export async function png(svg: string): Promise<Uint8Array> {
  await start()
  const drawing = new Resvg(svg, {
    font: {
      fontBuffers: [geist500, geist600, mono500].map((f) => new Uint8Array(f)),
      loadSystemFonts: false,
      defaultFontFamily: 'Geist',
    },
  })
  try {
    const image = drawing.render()
    try {
      return image.asPng()
    } finally {
      image.free()
    }
  } finally {
    drawing.free()
  }
}
