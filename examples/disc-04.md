# Verify scoped reads over loopback

[The verifier](disc-04.mjs) exercises the local SavedAddress scenario in the `do.discovery@0.2.0` draft (DISC-04). It runs as a separate Node process. Its expectations, paths and operations live here. It never imports the candidate SDK, registry or test fixtures.

Run the [negative controls](disc-04.test.mjs) on Node 22.23.3 with loopback enabled.

```sh
node --test examples/disc-04.test.mjs
```

For the joint run, set `API_QA_DISCOVERY` to the absolute path of `examples/disc-04.mjs` in this checkout. Run the Platform `discovery/host.test.mjs` test with the dotdo SDK and runtime paths set. The operator selects the verifier script before starting the test.

## What the process checks

The harness passes a loopback origin and a synthetic session over a private pipe for each phase. The verifier requires a stable origin and checks when the session must stay the same or change. At every phase it sends a direct GET and an RPC POST for the original West URL, East with the same local ID, a missing record and the replacement West URL. It compares the complete response body, status, cache directive and binding headers. Redirects fail.

| Phase | Allowed view |
| --- | --- |
| Initial read and restart after an interrupted owner move | West at its original path, E1, R1 |
| Original session revoked | None |
| Fresh session for the same subject | West at its original path |
| Old subject after handoff | None |
| New subject | West at its original path |
| Binding changed, before the new grant | None |
| New grant | West at its replacement path, E1, R2 |
| New grant revoked | None |

Nine phases produce 72 HTTP observations. A missing phase, unexpected reply or listener change fails the run. The process emits phase counts and a final count with `attested: false`. It never prints the credentials or private records.

This demonstrates externally observed HTTP behavior for synthetic sessions. The harness still controls the host and the credentials supplied to the verifier. The two processes share a local operating system account. This run cannot prove the internal owner move, verify production identity or authorize a release.

## Operator run with issuer and signed local evidence

Run [the operator](disc-04-operated.test.mjs) from this checkout on Node 22.23.3. Choose the candidate checkout independently and prepare its dotdo v4 runtime. Use the pinned [id.org.ai SDK signer](https://github.com/dot-org-ai/id.org.ai/blob/f8ef9158e5c6b717d3989ebe3fa67eb3779b6a26/src/sdk/oauth/access-token-jwt.ts) as a read-only input. No provider account or network access beyond loopback is needed.

```sh
export DISCOVERY_HOST=/path/to/platform/discovery/managed-fixture.mjs
export DOTDO_RUNTIME=/path/to/dotdo/packages/runtime
export ID_ACCESS_TOKEN_SDK="$(mktemp -d)/access-token-jwt.ts"
git -C /path/to/id.org.ai show f8ef9158e5c6b717d3989ebe3fa67eb3779b6a26:src/sdk/oauth/access-token-jwt.ts > "$ID_ACCESS_TOKEN_SDK"
node --test --test-reporter=spec examples/disc-04*.test.mjs
```

The operator checks the SDK file digest and uses its real access-token signer with a disposable RSA key and synthetic identities. This exercises the token format locally. The live api.sb exchange flow does not issue these test tokens.

1. Start the [witness](disc-04-operated.mjs) first and pin its ephemeral Ed25519 public key over a private pipe. Generate a fresh challenge for this run.
2. Start the candidate with the runtime path. Send only an issuer public key at startup. The operator controls admission, withdrawal, handoff, recovery and binding changes over its own pipe. The candidate receives neither signing key.
3. The witness receives one loopback origin, the challenge and a sequence of scoped sessions. It chooses its own paths, requests, phase order and exact expected responses. At every phase it compares six paths by GET and RPC. Only West S7 can be visible. Existing S8, East S7, the absent record and a path without a current grant must be indistinguishable.
4. Require 204 matching observations over 17 phases before signing. The local receipt binds the challenge, origin, profile, phase names, count and release and edition pins. It contains no credentials or private records. Verify against the previously pinned key and the outstanding challenge. Consume the challenge once. A partial run, substituted key, changed challenge, target, release or signature must fail.

The witness and candidate share a local OS account. The operator is trusted to launch the intended code and supply the synthetic sessions. The witness can report what the listener returned. Internal ownership, an independently hosted identity service and a production release decision remain outside this check. Ending the run drops the disposable keys.
