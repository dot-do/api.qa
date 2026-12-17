# Check preview and production independently

[verifySurfaces](surface-check.mjs) runs one evaluator twice against independent deployment identities. Each result has its own host, URL, commit, deployment ID, optional source digest, timestamp and list of exchanges. A successful preview cannot establish production behavior. Neither result authorizes a release.

## Run the local tests

With Node 22, the existing api.qa development dependencies and trusted sibling checkouts of primitives.org.ai, axp.org.ai and dotdo, run

```sh
npm run build
node --test examples/surface-axp.test.mjs examples/surface-check.test.mjs examples/surface-page.test.mjs
```

The tests use in-memory transports. Set `PREVIEW_RUNTIME_BUNDLE` to use the pinned MDXE build for [the launch announcement](page.feature). Otherwise digital-specs parses the standalone Gherkin directly.

The [MDXLD integration test](surface-page-mdx.test.mjs) also needs the built
[`mdxe/spec`](https://github.com/dot-org-ai/mdx.org.ai/tree/6be5a34350732d26e95563fb4ec32319fbfb3720/packages/mdxe)
and [`digital-specs/feature`](https://github.com/dot-org-ai/primitives.org.ai/tree/e330f8b27569ef8fa00a8e88aa995ca996040e7a/packages/digital-specs) exports available to this checkout,
and [Platform's offline CMS fixtures](https://github.com/dot-do/platform/blob/c4e1702a940b3cedad73facd55f00233e749eab4/github/edge/README.md)
with their sibling dependencies. In a scratch checkout, after building those
packages, link them locally if they are not already installed.

```sh
ln -s "$PWD/../mdx.org.ai/packages/mdxe" node_modules/mdxe
ln -s "$PWD/../primitives.org.ai/packages/digital-specs" node_modules/digital-specs
node --test examples/surface-page-mdx.test.mjs
```

## Check the launch announcement in MDXLD

[page.mdx](page.mdx) describes Friday in preview and Monday in production.
The operator's [assertions](page.assertions.json) expand the announcement
into post and home page checks. The [predicate mappings](page.predicates.json)
turn `readPost` and `postTitle` into vocabulary phrases. The MDX prose and
components never run. Inspect the expansion with a built MDXE CLI.

```sh
mdxe spec examples/page.mdx --assertions examples/page.assertions.json \
  --predicates examples/page.predicates.json --expand
```

The output must equal [page.feature](page.feature) byte for byte. To use the
same registry and transport shown below, supply this evaluator instead.

```js
import { readFileSync } from 'node:fs'
import { compileSpec } from 'mdxe/spec'
import { pageEvaluation } from './examples/surface-page.mjs'

const evaluate = pageEvaluation({
  compileSpec, uri: 'page.mdx',
  feature: readFileSync('examples/page.mdx', 'utf8'),
  expectedDigest: 'cb906de94931476d33d66320821ee1297bee8dbadbb7be7882b1c99e6a22e8ea',
})
```

api.qa checks the linked identity separately because it is absent from the
expanded Gherkin. Both formats must match the verifier's fixed launch digest.
Replacing the feature and handing the verifier a newly calculated digest
cannot approve a change. Keep the mapping files and the verifier outside
the target repository. For MDXLD, `evidence.specId` records the verified
identity and `evidence.specSourceDigest` identifies the original document,
including prose. `evidence.digest` identifies the approved Gherkin in both
formats. The deployment source remains separately bound in `subject`.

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
