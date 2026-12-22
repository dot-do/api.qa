# Verify public records without checkout

One workflow uses five real publishers. A caller reads records, checks a field, saves a selection, changes it and clears it. Only a private Cloudflare Test workspace is writable. There are no invented rows, purchases, customers, payment events or fallback responses.

## What passed on December 22, 2026

Each of two consecutive runs used fresh objects and fresh requests. Both passed all five profiles. These counts describe **one run**. A row means a projected record in a bounded page, and an assertion means one successful check inside the observer.

| Publisher | Independent page matches | Additional detail reads | Assertions |
| --- | ---: | ---: | ---: |
| [GLEIF](https://www.gleif.org/en/lei-data/gleif-api/) US legal entities | 5 | 2 | 74 |
| [USGS](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) earthquakes | 29 | 2 | 110 |
| [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) journal articles | 5 | 2 | 74 |
| [npm](https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md) Wrangler releases | 2 | 2 | 68 |
| [PyPI](https://docs.pypi.org/api/json/) Requests source distributions | 2 | 2 | 68 |
| **Total** | **43** | **10** | **394** |

In each run five objects restarted after durable commits and before replies. Five pairs of writes were launched concurrently. Exactly one write per pair committed. The other returned 412. Both candidates came from the same publisher. A real earlier reply failed the current-selection check. A second real row failed the first row's identity and field checks.

An early version failed during capture because it used an unsupported redirect mode. The checked code accepts only a direct 200 response. In a separate control, asking for the previous observer revision (`87a78903…`) yielded **zero of five** accepted results and a nonzero exit. The Crossref request in that control also returned 503. No retry was substituted for it.

## What the result means

| Evidence | Scope |
| --- | --- |
| [Lean model](Selection.lean) | The [checker](proof.mjs) reads exactly the eight decisions used by the transaction. For any finite serial history from a consistent book, each key commits at most once. Even after later changes or a clear, retrying a committed intent returns its first version and selection without restoring it. A conflicting intent or stale fresh write leaves state unchanged. Either serial order of two distinct fresh writes against one version admits only the first. |
| [Implementation](probe.mjs) | A separate Worker used the shared [api.qa judge](../../src/expect.ts), exact responses, pagination, conditional requests, matching, SQL observations, an actual object abort and reads after restart. The Worker launched competing requests and observed their outcomes. It cannot determine the scheduler's internal interleaving. |
| Deployment | The evidence is for a private Test service. It supplies no signed production attestation, payment evidence, licensing decision or availability promise. |

The theorem assumes an immutable edition in a workspace, validated requests, correct keys, exact intent equality, one record per ID, serial atomic commits and durable first replies. It abstracts a record by ID and a clear by absence. The version counter must fit the host's exact integer range. It does not verify JavaScript, header parsing, SQLite, Cloudflare, the compiler or publisher accuracy. Changing the packaged source bytes changes the source digest. A new publisher needs its own mapping and corroboration, and can reuse the selection proof under the same assumptions.

The [requirements](requirements.json) pin publisher endpoints, compared fields, operation names and page size independently of Builder. The [reader](publisher.mjs) rehashes stored source bytes and reconstructs expected fields. It then requests the complete bounded source page directly and compares every projected record, followed by two detail reads. For npm this includes a repeat read of a pinned version. Agreement concerns the selected fields. A shared publisher or cache can still be wrong. The buyer API receives real IDs and values. Workspace handles, concurrency tags and request keys are control metadata.

The Test operator, revision labels, SQL inspection and remote preview are trusted. The source digest covers the packaged owner and observer modules, the compiled judge dependencies and the proof challenge. It is separate from the per-workspace edition digest of publisher bytes. Raw records, editions and commit histories stay in Cloudflare. A new run can see different records. The [controller](verify.mjs) accepts only bounded aggregate results for the specified revision. Missing evidence, changed pages, timeouts and unavailable publishers cannot pass. Every source stays in the denominator.

This profile has no payment capability. For a payment claim, require a separate [Stripe Sandbox](https://docs.stripe.com/sandboxes) run against that sandbox's own provider objects and events. If the sandbox or the required provider evidence is absent, leave the claim unverified. Never count a fixture, a local charge log, a public-record result or a live transaction as Sandbox evidence.

## Inspect the contract

Use [Builder `d6baa30`](https://github.com/StartupsStudio/sb/tree/d6baa305edec6c383a5a1df697aa495a4ce61193/spec/examples/first-five/sources) with this checkout. The run used Node 22.23.3, Lean 4.24.0 and Wrangler 4.112.0. From the api.qa root with `SB` set to the absolute Builder path and `LEAN` pointing to the checker, run the source checks below.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
node examples/sources/proof.mjs
node examples/sources/prepare.mjs --expand
```

Expansion reads the small catalog, shows the independent requirements alongside it and checks the decision table. It never writes a definition or fetches data. Changes to the catalog and the independent policy must agree. This is a hand-authored profile. The proof derives from the checked table, and the observation status always starts unverified.

## Run remotely

Use only an authorized private Cloudflare Test account. Keep the project free of public routes, preview URLs, schedules and payment bindings. Check the owner and probe names and bindings first. To use a **new** unused Test slot, set `TEST_NAME` to `qa-source-test-` followed by 8–14 lowercase letters or digits. This command prepares source files and prints a temporary directory and revision.

```sh
node examples/sources/prepare.mjs "$TEST_NAME"
```

Set `DIR` and `REVISION` from that output. Inspect both generated Wrangler configurations. The owner receives one new SQLite Durable Object namespace. The probe receives separate service and operator bindings to that owner. From a shell with the chosen Test account and Wrangler selected, start the remote preview.

```sh
(cd "$DIR/owner" && wrangler deploy --config wrangler.json)
(cd "$DIR/probe" && wrangler dev --config wrangler.json --remote --ip 127.0.0.1 --port 14882 --inspector-port 14883)
```

In a second shell from the api.qa root, send the bounded control requests through Wrangler's loopback connection. Never run either data path in a local emulator.

```sh
node examples/sources/verify.mjs "$REVISION"
```

Stop the preview afterward. A pass requires every source, all page and detail matches, the full assertion count, a restart and a competing write pair per source. A failure or inconclusive check exits nonzero. No source bytes or payment keys belong in the output.

### Reproduce the checked profile

The account was at its Worker limit. We reused an existing private, route-free Test slot with only the original v1 SQLite class and a version label. The [adapter](existing.mjs) preserves its class name. New object names have a separate `public-record@1/` prefix. The owner packaged the new source code, the adapter and two shared Builder modules. It excluded the old purchase handler and fixtures. It never addressed previous objects.

Use `node examples/sources/prepare.mjs --expand --reuse-purchase-test` to inspect this exact variant without a deployment. Its source pins are below.

| Source | SHA-256 |
| --- | --- |
| Owner | `262e3ac935a47951ed97243cce58afcbc8e306223844ea8c0dcc8ba0d761b418` |
| Lean challenge | `42f8de265ce0e5208b642a971565c29454a06c8d66313ce635d959c9315a959f` |
| Combined revision | `7bca432e36ece09b5d2951824e7ccd0bc0d3d656bc829729f91a21c18a42a8ee` |

A fresh private slot has a different digest because it omits the adapter. For an authorized compatible private slot, record its single prior version and verify its isolation, class, migration tag and bindings before using `node examples/sources/prepare.mjs "$TEST_NAME" --reuse-purchase-test` with the existing `qa-purchase-test-` name. Never point this option at production or an active experiment. Stop the preview, confirm the active version is still yours and use `wrangler rollback "$PRIOR_VERSION" --name "$TEST_NAME" --yes`. Verify the restored version and bindings. The recorded run restored the prior owner at 100%. Rollback leaves the isolated Cloudflare records in place.
