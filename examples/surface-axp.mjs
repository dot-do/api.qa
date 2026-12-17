import { createHash } from 'node:crypto'
import { AXP_PINNED_SPEC, parsePinnedSpec, verifyPinnedSpec } from '../dist/src/pinned.js'

// Mirror the two static, unauthenticated discovery messages in discovery.ts.
// Tool invocations require a separate operator-approved evaluator.
const approvedPosts = Object.freeze([
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'api.qa', version: '0.1.0' },
  } },
  { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
].map(value => Object.freeze({ path: '/mcp', body: JSON.stringify(value) })))

// Accept the exact bytes produced by compileAxpCases. A candidate cannot
// replace the acceptance owner's digest by supplying its own matching pair.
export function axpEvaluation({ specText, digest }) {
  const { name, version, digest: expectedDigest } = AXP_PINNED_SPEC
  if (typeof specText !== 'string' || digest !== expectedDigest ||
      createHash('sha256').update(specText).digest('hex') !== expectedDigest) {
    throw Error('AXP spec does not match the approved digest')
  }
  const spec = parsePinnedSpec(specText)
  if (spec.name !== name || spec.version !== version) throw Error('Unexpected AXP metadata')
  const ids = spec.requirements.map(row => row.id)
  async function evaluate({ subject, fetcher }) {
    if (typeof fetcher !== 'function' || new URL(subject.baseUrl).origin !== subject.baseUrl) {
      throw Error('AXP discovery requires a root origin and a guarded transport')
    }
    const report = await verifyPinnedSpec(subject.baseUrl, specText, {
      fetcher, expectedDigest, mode: 'remote', delayMs: 0, seed: 11,
    })
    if (report.target !== subject.baseUrl || report.spec.name !== name || report.spec.version !== version ||
        report.spec.digest !== expectedDigest || report.requirements.length !== ids.length ||
        report.requirements.some((row, i) => row.id !== ids[i])) throw Error('AXP report mismatch')
    const requirements = report.requirements.map(({ id, verdict, notApplicable }) =>
      ({ id, verdict, ...(notApplicable ? { notApplicable } : {}) }))
    const failed = requirements.filter(r => r.verdict !== 'pass').map(r => r.id)
    const notApplicable = requirements.filter(r => r.verdict === 'pass' && r.notApplicable).map(r => r.id)
    const summary = {
      pass: ids.length - failed.length - notApplicable.length,
      fail: failed.length, notApplicable: notApplicable.length,
    }
    return {
      status: report.passed && !failed.length ? 'pass' : 'fail',
      name, version, digest, verifierVersion: report.verifierVersion, summary, requirements, failed, notApplicable,
    }
  }
  evaluate.approvedPosts = approvedPosts
  return Object.freeze(evaluate)
}
