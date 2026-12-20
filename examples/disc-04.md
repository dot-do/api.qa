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
