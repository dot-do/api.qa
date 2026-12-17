# Listings across HTTP and MCP

[Two English scenarios](listings.feature) cover homes and jobs at first publication, after an update and after withdrawal. Each row checks the HTTP result, isolation from another source and the MCP tool result. Withdrawn listings return HTTP 404 and a tool error inside a successful MCP response.

## Run locally

Use Node 22.19+ with sibling checkouts of `primitives.org.ai` (including `digital-specs`), `api-startups` and `vemi`. Install the compiler dependencies and build Vemi and api.qa first. From the api.qa root, use the trusted local fixtures and the profile digest recorded for this example.

```sh
export LISTINGS_DIR="$(cd ../api-startups/research/2026-12-16/listings && pwd)"
export PROFILE_SHA256=411d77f1099aabff0061a88fd642b38c9e7e7be20e58095b4e87cefa69a9cdbd
node examples/digital-listings.mjs "$LISTINGS_DIR" "$PROFILE_SHA256"
node --test examples/digital-listings.test.mjs examples/verify-listings.test.mjs
```

The [adapter](digital-listings.mjs) checks the supplied digest against the [approved profiles](listings.profiles.json). The top-level `pin` is the SHA-256 digest of the complete file bytes. Each `profiles[i].digest` is the hash of the compact JSON for that profile. The open-source `digital-specs` verifier compares each compiled profile with the independently specified expectation in the same slot. A missing row, altered value or reordered check stops the run before the target loads.

The [local api.qa runner](verify-listings.mjs) then imports the operator-selected `fixtures.ts` and `preview.ts`. Only use a trusted directory. Expect `contractStatus` of `pass`, 18 passing checks and two deliberate failures in `staleControl`. The stale home price must fail both HTTP and MCP while source isolation still passes.

The digital listings CLI writes JSON to stdout even when an ordinary target check fails. It finishes the matrix and the control before returning a nonzero exit code. Use `status` for the overall result and `passed` for the count of successful target checks. An invalid pin, a compiler error or an unusable fixture can stop collection before a report exists. Calling `verifyListings` directly still stops at the first failed profile by default.

## Replay without the target

The [replay adapter](listings-replay.mjs) reads response status and selected JSON paths from captured exchanges. Checks cover the listing ID, price or title, wrong-source HTTP status, withdrawal HTTP status and the MCP tool's `result.isError` on withdrawal. The full MCP and JSON-RPC envelope, response headers and unrelated fields are outside this pilot. The report omits raw bodies.

From the api.qa root, save the report once. Supply the profile hash from the acceptance owner independently of the report.

```sh
node examples/digital-listings.mjs "$LISTINGS_DIR" "$PROFILE_SHA256" > report.json
node examples/replay-listings.mjs report.json "$PROFILE_SHA256"
```

The [pinned replay command](replay-listings.mjs) needs only Node, the local profile and replay files, and the sibling `digital-specs/src/verify.mjs`. It checks both the profile bytes and the report's `pin` against the supplied hash. It reconstructs every expectation from the approved profiles and reads only observations from the replay section. Removing a claim and its observation leaves 17 passing checks and one inconclusive check, even when the report still says it passed.

The control must reproduce the original home price of 325000 over both HTTP and MCP against the updated price of 319000. Source isolation must still pass. Look for `staleDetected: true` and an overall `status` of `pass`. The pinned command returns 0 for a pass, 1 for a failure and 2 for inconclusive evidence or invalid input.

To inspect the claims enclosed in the file with the standalone verifier, run both commands below. The second should exit 1 because it checks the deliberately stale price.

```sh
node ../primitives.org.ai/packages/digital-specs/bin/replay.mjs report.json
node ../primitives.org.ai/packages/digital-specs/bin/replay.mjs report.json --stale-control
```

The standalone commands trust the enclosed claim set. The pinned command detects missing obligations, but anyone able to rewrite unsigned observations can still fabricate a result. These synthetic snapshots cover lookup behavior only. Expiry scheduling, payments and deployed behavior require separate tests. Release approval requires a separately controlled baseline and independent observations.
