#!/usr/bin/env node
/**
 * PoC (studio#32) — FILE path: execute a dynamically-supplied vitest-style
 * suite file in the `api.qa/vitest@1` sandbox and print structured results.
 *
 *   node poc/run-file.mjs poc/sample-suite.mjs
 *   node poc/run-file.mjs <file> [--origin https://example.com] [--seed 42]
 *                                [--sandbox] [--module [--export name]]
 *
 * Uses the repo's OWN localExecRunner (src/exec/dialect.ts via dist/):
 *   - validateDialectSource — closed import surface (only "vitest",
 *     "suite:env", "suite:module"); no dynamic import, eval, new Function
 *   - createGatedFetch — the A.8.6.3 network floor (metadata IPs, loopback,
 *     RFC1918, CGNAT, ULA refused; per redirect hop), verb gate (mutating
 *     verbs only when sandbox), fail-closed violation sink
 *   - seeded Math.random, wall-clock breaker, non-vacuity + output caps
 *
 * The local runner executes the SAME harness bytes the hosted Worker Loader
 * isolate runs (VITEST_SUBSET_SOURCE) — parity by construction. Requires
 * `npm run build` (imports from dist/).
 */
import { readFile } from 'node:fs/promises'
import { localExecRunner } from '../dist/src/exec/dialect.js'

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
if (!file) {
  console.error('usage: node poc/run-file.mjs <suite-file> [--origin URL] [--seed N] [--sandbox] [--module] [--export name]')
  process.exit(2)
}
const flag = (name) => args.includes(`--${name}`)
const opt = (name) => {
  const i = args.indexOf(`--${name}`)
  return i !== -1 && args[i + 1] !== undefined ? args[i + 1] : undefined
}

const source = await readFile(file, 'utf8')
const runner = localExecRunner()
const outcome = await runner.run({
  artifactKind: flag('module') ? 'module' : 'document',
  testsSource: source,
  exportName: opt('export'),
  origin: opt('origin') ?? 'https://example.com',
  vars: {},
  environment: 'public',
  sandbox: flag('sandbox'),
  seed: Number(opt('seed') ?? 42),
  declarativeRows: 0,
})

console.log(JSON.stringify(outcome, null, 2))
process.exit(outcome.status === 'ran' && outcome.results.every((r) => r.status === 'pass') ? 0 : 1)
