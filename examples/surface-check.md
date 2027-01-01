# Check preview and production independently

[verifySurfaces](surface-check.mjs) runs one evaluator twice against independent deployment identities. Each result has its own host, URL, commit, deployment ID, optional source digest, timestamp and list of exchanges. A successful preview cannot establish production behavior. Neither result authorizes a release.

## Run the local tests

With Node 22, the existing api.qa development dependencies and trusted sibling checkouts of primitives.org.ai, axp.org.ai and dotdo, run

```sh
npm run build
node --test examples/surface*.test.mjs
```

The tests use in-memory transports. Set `PREVIEW_RUNTIME_BUNDLE` to use the pinned MDXE build for [the launch announcement](page.feature). Otherwise digital-specs parses the standalone Gherkin directly.

## Supply the operator bindings

The example assumes the operator provides the approved commit IDs, an authenticated registry client, the deployment transport and the approved parser. Store the policy separately from the candidate.

```js
import { readFileSync } from 'node:fs'
import { verifySurfaces } from './examples/surface-check.mjs'
import { pageEvaluation } from './examples/surface-page.mjs'

const policy = {
  repositoryId: 42, path: 'posts/launch.mdx',
  preview: { baseUrl: 'https://pr-1.homes.test', revision: approvedPreviewSha },
  production: { baseUrl: 'https://homes.test', revision: approvedProductionSha },
}
const evaluate = pageEvaluation({
  compileGherkin,
  feature: readFileSync('examples/page.feature', 'utf8'),
  expectedDigest: 'cb906de94931476d33d66320821ee1297bee8dbadbb7be7882b1c99e6a22e8ea',
})
const { preview, production } = await verifySurfaces({
  policy, resolveSurface, transport, evaluate,
})
for (const result of [preview, production]) {
  console.log(result.subject.hostname, result.subject.revision, result.status, result.evidence?.failed)
}
```

`resolveSurface(key)` must retrieve a trusted deployment record that independently matches all five fields in `key` (`surface`, `repositoryId`, `path`, `baseUrl`, `revision`). Include a nonempty immutable string `deployment` and, for listings, the exact source text in `source`. If present, `sourceDigest` must match that text. Forging a record by echoing the lookup key would remove the independent check. The verifier repeats the lookup after probing and discards the verdict if the deployment or source changed.

`transport(url, init, subject)` must connect to the selected deployment. It receives the frozen deployment identity separately from the HTTP options. Check authenticated routing or per-response revision proof here. The registry lookups alone cannot detect a misrouted response behind an unchanged registry entry. Restrict network destinations independently, including DNS resolution. Keep redirects disabled. Use distinct HTTPS hosts, full lowercase Git SHAs and, for listings or pages, optional URL prefixes.

## Choose an evaluator

- [Pages](surface-page.mjs) checks the post API, the `getPost` MCP response, and three home representations. The approved feature expects Friday in preview and Monday in production. HTML and Markdown must omit the opposite title. The three home responses must match their requested media types.
- [Listings](surface-listings.mjs) accepts `listingEvaluation({profile, profileSha256, compileGherkin})`. It uses the same contract and read probes as the independent Test worker, including the required-policy check.
- [AXP](surface-axp.mjs) accepts `axpEvaluation({specText, digest})` from the approved AXP Gherkin compiler. It uses api.qa's pinned AXP 2.6.0 verifier at the root origin. The 24 requirement results retain structured applicability markers. Counts of applicable passes exclude those markers.

Custom evaluators receive `{subject, source, fetcher}` and return `{status, ...evidence}`. Use the supplied fetcher for all observations. The default allows only GET and HEAD within the bound URL. The evaluator may publish exact static `/mcp` request bodies through `approvedPost` or `approvedPosts`. To combine the built-in page and AXP evaluations in a trusted wrapper, set `combined.approvedPosts = [...axp.approvedPosts, page.approvedPost]`. Off-host discovery and redirects remain blocked. A refused request, lost registry binding or missing observations produce an inconclusive result.
