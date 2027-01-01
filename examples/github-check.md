# api.qa GitHub App

The [local receiver](github-check.mjs) accepts GitHub App check requests and prepares a queued `api.qa / behavior` check. Run `node --test examples/github-check.test.mjs` from the api.qa root. The tests use signed synthetic requests and an in-memory queue.

The separate [Test service](test-app.md) uses this receiver, a SQLite worker and a GitHub reporter restricted to the dedicated fixture. It supports both signed deliveries and polling.

## Keep the Apps independent

Register the [private manifest template](github-app-manifest.json) separately from the deployment App. Replace all `.invalid` URLs with endpoints you control and implement the [GitHub manifest registration flow](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest). Give api.qa its own App ID, installation, webhook secret and private key. Only api.qa should own its check and approved profiles. The template requests Checks write access and subscribes to [check suites](https://docs.github.com/en/webhooks/webhook-events-and-payloads#check_suite).

## Receive a delivery

```js
import { receiveGitHubCheck } from './examples/github-check.mjs'

const response = await receiveGitHubCheck(request, {
  secret,
  policy: { appId, installationId, repositoryId, profileSha256, execution: 'preview' },
  enqueueOnce,
})
```

Pass the original Web `Request` over HTTPS with an ingress body size limit. The receiver [verifies the HMAC](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) over the raw body before decoding it. Supply the secret and policy from api.qa configuration. The planner accepts `requested` and `rerequested` only, binds the job to the exact suite head SHA, and supports an optional policy `expectedHeadSha`. Policy selects `preview` or `worker`.

Implement `enqueueOnce(key, job)` as one durable transaction. Return `true` after storing a new job (HTTP 202), `false` for an existing [delivery ID](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks#use-the-x-github-delivery-header) (200), or throw on failure (503). Unrelated signed events receive 204. Delivery IDs are headers outside the signed body. Make downstream work idempotent too.

## Test a proposed conclusion

The [preview consumer](preview-verification.mjs) reads the feature using MDXE, then issues three requests using api.qa’s observer. It compares five claims. These cover the three observed field sets, the contract and the MCP reply envelope. Run full discovery and protocol conformance separately.

The pinned listing profile requires the price check. An author can propose `@warn`. The compiler keeps this marker on the same profile ID. The contract fails until the acceptance owner approves a policy change. api.qa still probes all three endpoints. A stale price with that tag therefore produces a failed policy comparison and two separate incorrect-price observations. An unrecognized tag leaves the required policy in force.

Run `npm run build`, then `node --test examples/preview-check.test.mjs examples/github-check.test.mjs` in the api.qa checkout with the sibling digital-specs workspace ready. The [Test handoff](preview-check.mjs) accepts a job from the receiver, an independently configured preview policy, the MDXE `compileGherkin` function and a trusted `resolveTest` adapter. The resolver looks up a preview by repository, commit, namespace and path and returns `{receipt, source, fetch, generation}`. The original in-memory demo omits the generation. The durable demo increments it when a retired preview reopens.

```js
// Ephemeral Test keys. Production would keep the private key with api.qa alone.
const { privateKey, publicKey } = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify'])
const policy = {
  appId, installationId, repositoryId, execution: 'preview', profileSha256, runtimeDigest,
  namespace: 'homes.test', path: 'fixtures/homes.mdx', profile: 'homes-update',
}
const envelope = await runPreviewCheck(job, { policy, resolveTest, compileGherkin, privateKey })
const decision = await verifyPreviewCheck(envelope, { job, policy, resolveTest, publicKey })
```

Import the two functions from `./examples/preview-check.mjs`. The collector signs its own result in a Test-only envelope. The consumer checks the signature with a separately supplied public key, binds the result to the requested suite, verifier version, runtime, deployment and profile, rebuilds the mandatory claims from the pinned bytes, and rechecks current registry state. Evidence expires within 60 seconds. Missing, changed, unsigned or expired evidence gives an inconclusive result. Pass `deadlineMs` as the absolute Unix deadline in milliseconds to propose failure when time runs out.

Every decision carries `dryRun: true` and `releaseAuthorized: false`. A simulated `success` indicates the expected Test behavior only. The signature authenticates a local example. The underlying observations remain advisory.

## Restart and retry

The [Test worker](worker.md) stores accepted deliveries and signed observations in a private SQLite database. It retries when the preview is missing and rechecks the current deployment generation before reporting. The Platform integration fixture runs it in a separate process over an authenticated loopback connection. The fixture supplies both Apps' configuration, so this remains a local exercise.

## Outstanding independent checks

The GitHub App is one reporter. The verifier also needs to accept a protected native review without an installation or GitHub request. Platform.do supplies the authorized binding and immutable candidate. api.qa independently selects the mandatory profile and records its observations. Keep the verdict separate from release authority.

Use the local `dot-do/specs` drafts on `codex/spec-vision` at `8342023` plus working changes. Each row needs a successful run and a failing control.

| Draft and scope | What the verifier must observe |
| --- | --- |
| Namespace 0.2.0 · NS-07, NS-09, NS-11 | Block and count GitHub attempts before cold start. Verify one protected merge and one served release on HTTP and MCP despite notification replay. Withhold a required approval or replace the binding and reject publication. A stale surface fails even if the candidate reports success. |
| Discovery 0.2.0 · DISC-04 and Action 0.13.0 · AC-02–04 | Give West and East different S7 records. An authorized retry on a second transport recovers one receipt after a lost reply. A revoked session gets no private result. Check independent delivery and charge counts. |
| Observation 0.1.0 · OB-01–06 and Product binding 0.1.0 · PB-01–06 | Compare the original cohort, cutoff, candidate and permitted evidence across clients. Keep a restatement separate. Remove delivery confirmation while the fee check still passes. The reviewer must withhold a delivery verdict. |
| Agent continuity 0.1.0 · `return/v1` | Deliver a timer after revocation. Check the caller's context against independent source and delivery logs. Current guidance remains visible, with no private read or send under the revoked assignment. |

**Local control.** With the [preview tests](preview-check.test.mjs) and verifier matching `885f077`, Node 22.23.3 passed nine cases using `node --test examples/preview-check.test.mjs`. They cover pinned observations and expiry. The first missing check is an independently controlled native release with GitHub blocked. A simulated GitHub outcome cannot satisfy it.

## What remains

The receiver's `check` is a proposed [check creation body](https://docs.github.com/en/rest/checks/runs#create-a-check-run). Hosted operation requires a separately deployed service, durable queue, authenticated preview registry, protected policy, trusted verifier build and independent signing authority. Only that service should report a real GitHub conclusion. The example makes no GitHub calls.
