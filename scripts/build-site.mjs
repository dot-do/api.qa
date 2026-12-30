#!/usr/bin/env node
/**
 * Build the site's scripts, styles and fonts into public/_site/.
 *
 *   node scripts/build-site.mjs [outdir]
 *
 * wrangler runs this before every deploy, dry run and `wrangler dev` (see
 * `build` in wrangler.jsonc), so nobody has to remember it. The output isn't
 * committed.
 *
 * site.js   site/js/site.js and what it imports, including the page functions
 *           from src/site that the Worker also uses
 * engine-*  the 3D letter with three.js, fetched only when it's about to show
 * wait.js   the page shown while a check runs: the field behind it and the
 *           requests as they're made. Only that page asks for it
 * site.css  site/css, in the order below
 * *.woff2   Geist and Geist Mono (SIL Open Font License), so no page asks
 *           anyone else for a file
 *
 * site/js/theme.js isn't here: it has to run before anything is drawn, so
 * src/site/serve.ts puts it in the page.
 */
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = process.argv[2] ?? join(root, 'public/_site')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

/** src/site is plain functions and text. Saying so lets the bundle leave out the pages the browser never draws. */
const pure = {
  name: 'pure',
  setup(b) {
    b.onResolve({ filter: /^\.{1,2}\/.*\.(js|ts)$/ }, async (a) => {
      if (a.pluginData === 'seen' || !/[\\/]src[\\/]site/.test(a.resolveDir + a.path)) return
      const r = await b.resolve(a.path, {
        resolveDir: a.resolveDir,
        kind: a.kind,
        importer: a.importer,
        pluginData: 'seen',
      })
      return r.errors.length ? r : { path: r.path, sideEffects: false }
    })
  },
}

await build({
  entryPoints: [join(root, 'site/js/site.js')],
  outdir: out,
  bundle: true,
  minify: true,
  splitting: true,
  format: 'esm',
  target: ['es2022', 'safari16'],
  chunkNames: '[name]-[hash]',
  legalComments: 'none',
  plugins: [pure],
  logLevel: 'warning',
})

/* The page shown while a check runs has a script of its own, because it has to start before the rest of the page arrives. */
await build({
  entryPoints: [join(root, 'site/js/wait.js')],
  outdir: out,
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022', 'safari16'],
  legalComments: 'none',
  logLevel: 'warning',
})

const css = ['kit', 'qa', 'phone'].map((f) => readFileSync(join(root, `site/css/${f}.css`), 'utf8')).join('\n')
await build({
  stdin: { contents: css, loader: 'css', resolveDir: join(root, 'site/css') },
  outfile: join(out, 'site.css'),
  bundle: true,
  external: ['*.woff2'],
  minify: true,
  target: ['chrome111', 'safari16', 'firefox113'],
  logLevel: 'warning',
})

for (const [pkg, file, name] of [
  ['geist', 'geist-latin-wght-normal', 'geist'],
  ['geist-mono', 'geist-mono-latin-wght-normal', 'geist-mono'],
])
  cpSync(join(root, `node_modules/@fontsource-variable/${pkg}/files/${file}.woff2`), join(out, `${name}.woff2`))

writeFileSync(
  join(out, 'LICENSE-fonts.txt'),
  readFileSync(join(root, 'node_modules/@fontsource-variable/geist/LICENSE'), 'utf8'),
)
