# Run the api.qa Test queue

The [worker](worker.mjs) connects the [GitHub receiver](github-check.md) to the [independent preview verifier](preview-check.mjs). SQLite keeps jobs and signed Test observations across restarts. No code here calls GitHub, opens a public listener, deploys a preview or authorizes a release.

## Run the tests

Use Node 22.23.3 with the existing sibling `primitives.org.ai` checkout and its digital-specs dependencies ready. From the api.qa root run

```sh
npm run build
node --test examples/worker.test.mjs
```

Node 22 may print an experimental SQLite warning. The tests use temporary databases and ephemeral Ed25519 keys.

## Wire the three roles

Use a private local SQLite file owned by api.qa, outside the preview checkout. Supply the [operator policy](github-check.md#test-a-proposed-conclusion) independently of the proposed code. Use the same public verification key and policy across restarts. The resolver accepts the repository ID, commit, namespace and path and returns the current `{receipt, source, fetch, generation}`, or no target. A positive generation is mandatory. Reopening a retired preview must advance it even when the bytes are identical.

```js
import { receiveGitHubCheck } from './examples/github-check.mjs'
import { openCheckWorker } from './examples/worker.mjs'

const shared = { filename, policy, resolveTest, publicKey }

// Receiver. Forward the original signed Request and return the response.
const ingress = openCheckWorker(shared)
const response = await receiveGitHubCheck(request, {
  secret, policy, enqueueOnce: ingress.enqueueOnce,
})
ingress.close()

// Collector. Only this process needs the Test signing key and MDXE parser.
const collector = openCheckWorker({ ...shared, privateKey, compileGherkin })
const attempt = await collector.processNext()
collector.close()

// Reporter. Recheck at read time, using the delivery key from the receiver.
const reader = openCheckWorker(shared)
const key = 'github:' + policy.appId + ':' + deliveryId.toLowerCase()
const current = await reader.report(key)
reader.close()
console.log(current?.decision)
```

These are separate entry points. In a long-running service, keep connections open and close them on shutdown. The public key lets a reporter verify results without signing authority. Use process and file permissions to protect this local database. The example does not enforce read-only database access.

## Schedule work and read the result

Each call to `processNext()` claims one due job. Schedule another call immediately to drain other work. `empty` means no outstanding work. On `busy`, sleep until `nextAttemptAt` or the next enqueue. `waiting` schedules a retry for missing or inconclusive evidence. `completed` ends collection for that delivery. Discard a `superseded` attempt because it lost its lease.

Defaults are a 1 second retry, a 10 second lease and a 60 second deadline from enqueue. Set `retryMs`, `leaseMs` and `deadlineMs` as positive durations. The deadline is saved once as an absolute time. A crash can repeat the three read-only probes when the lease expires. An older collector cannot overwrite a replacement. Redeliveries deduplicate on the delivery key within an operator policy. A new delivery ID requests another run.

Use `report(key)` for display. It returns `null` for an unknown delivery. Read `decision`, since a completed job can have stale evidence. The reporter rechecks the signature, mandatory claims, deployment and generation. Evidence expires after `ttlMs` (at most 60 seconds) or the original deadline, whichever comes first. Inconclusive evidence gives a pending conclusion before the deadline and a proposed failure afterwards. Request a fresh run to replace expired evidence.

Every decision carries `dryRun: true` and `releaseAuthorized: false`. Keep the database and raw observations private. This pilot leaves scheduling, retention, authenticated registry transport and live GitHub reporting to the operator.
