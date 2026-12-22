# Recover the first receipt after a later edit

**Proved for two programs. Observed on two private Cloudflare Test deployments
on December 22, 2026. Both deployments have been superseded.**

A buyer saves A. The object commits and stops before the reply arrives.
The buyer reads the version and saves B. Only then does the buyer retry A.
The retry must return A's first receipt without reverting B. The check repeats
after clearing the selection and requires denial when authority is withdrawn.

## Result

| Binding | Contract | Program | Cloudflare version | Runs | Checks per run |
| --- | --- | --- | --- | ---: | ---: |
| npm releases | `7c06d0e1` | `9f3b1d18` | `c84e40a6-5d85-4af9-9716-211e8c7b1f36` | 2 | 47 |
| GLEIF entities | `e75285bc` | `33ae6aa7` | `1919482a-7169-448a-aa07-b21500939c6a` | 2 | 47 |

The [record](evidence.json) contains exact pins, aggregate observations, times
and negative controls. [Replay](report.mjs) checks the proof challenges and
reports each claim's origin, evidence and first trusted dependency. The
one-hour observation window ends earlier on replacement or rollback. A new
edition, route, deployment or policy requires a fresh observation.

Every run opened a different private workspace. The observer corroborated the
entire captured page against the publisher, two records for npm or five for
GLEIF, plus two direct detail reads. It obtained an additional real ID outside
the edition for the missing-row case. No generated publisher records, payment
objects, local data runs or fallback responses were used. The four workspaces
each had one post-commit restart, one pair of competing writes and four
committed changes. Exactly one contender committed in each pair. Concurrency
here measures outcomes. The observer cannot infer the internal interleaving.

Two 20-byte programs differ only in their provider operand. They use one
compiler, typed Digital Specs plan, general Lean proof, interpreter and
observer. Switching to GLEIF required the declarative provider override and
a second build and upload. There was no edit to those shared sources between
runs and no Product-specific Lean. Both providers already had adapters. The
two real missing-ID reads are provider-specific verification work written
before the runs. This pilot counts as one composition.

The first source and proof packaging runs took 3.590 s and 2.283 s on the
build machine. The repeat packages including the version-bound observer took
2.589 s and 2.425 s. These are individual timings with dependencies built,
including the model, program and two negative Lean checks. They exclude upload
and remote observation.

## What Lean establishes

The [baseline](baseline.mjs) reports the existing [serial selection
model](../sources/Selection.lean) proved and the composition unproved. It
exits 2. The [independent requirements](profile.json) and [policy](policy.mjs)
require both the successful and refused Digital Specs cases, typed assertions,
origins, source binding and every claim. Omitting an obligation blocks Test.

The [checker](certify.mjs) accepts only fixed-length byte values from a trusted
compiler checkout. It constructs the theorem statement itself, pins the
[program semantics](https://github.com/dot-org-ai/primitives.org.ai/blob/ff5bedb4048f154f615f177c8cde15993c741d11/verification/composition/Program.lean)
and checks the concrete decoding with Lean 4.24.0. Each accepted challenge
prints exactly the approved axioms `propext` and `Quot.sound`. The
[bridge](Bridge.lean) relates executed commands, including append arguments
and returned identities, to the independent serial specification. The
recovery proof runs the decoded program for arbitrary intervening requests,
including refusals and clears. A successful retry requires current authority,
the same key and intent and the same immutable source scope.

| Required claim | Formal evidence | Observed boundary |
| --- | --- | --- |
| `Record.select.type` | `refineStep` projects the success and refusal variants to the typed reply. | HTTP status, content type, decoded JSON, effect and version tag |
| `Record.select.sameRecord` | `lookup_spec` and `sound` preserve the requested workspace, provider, edition and ID in the append and receipt. | Publisher projections and lookup, stored intent and complete receipt |
| `Record.select.oneCommit` | `history` preserves a consistent count for every key. The serial model covers both orders of a race. | Interrupted commit, changed instance, conflict, stale write, competing submissions and SQL audit |
| `Record.select.originalReceipt` | `recovery` returns the first receipt after arbitrary later calls. | The first retry comes after B and returns A. It still works after a clear. |
| `Record.select.preserveLaterSelection` | The same theorem returns the unchanged later state. | B stays current, then a later clear stays empty. |
| `Record.select.deniedNoEffect` | `refusals` handles revoked access, wrong scope and missing rows. `refineStep` covers conflicts and stale versions. | Exact 403, 404, 409 and 412 responses with unchanged history |

The proof assumes a correct index with one row per ID in one immutable
edition. Record identity represents its fields. The host supplies a validated
key and request, accurate workspace and authority, exact integer arithmetic
within range, a consistent initial book, truthful reads, serial atomic
appends and durable first receipts. The inspected host checks row uniqueness,
headers, edition, live grant and safe integers. The object name scopes the
ledger. A synchronous transaction inserts key, intent and receipt together.

**Outside the theorem** are the resolver and compiler, GraphDL-to-claim
interpretation, JavaScript interpreter, HTTP and JSON, projection of real
fields, issuer of Test grants, storage durability, Cloudflare and publisher
truth. The program check catches a bad compiler output within this bounded
language. It supplies no blanket proof of applications or external effects.

## What the controls rule out

- Lean refutes both a well-typed read from the current head on retry and
  a write of the head in place of the looked-up row. Each violation is
  conditional on the identities or receipts differing. No fabricated record
  is needed. Failure to complete a proof by itself is only inconclusive.
- [Source checks](check.mjs) remove claims and cases, change assertion types,
  alter the program and exchange the real compiled images after checking.
  The package gate rejects substitution. The Wrangler Data module in each
  dry-run output matched the certified bytes.
- [The observer](probe.mjs) rejects the genuine B receipt when judging A
  and detects a mismatch against a shorter history. Withholding the audit
  binding gives an inconclusive verdict. After grant withdrawal both replay
  and a fresh write return 403.
- The GLEIF observer refused npm's actual subject with HTTP 404 between two
  passing runs. After rollback [the platform check](control.mjs) rejected the
  superseded GLEIF release.

The [packager](prepare.mjs) binds contract, plan, compiler, proof inputs,
checked image, host, configuration and policy into the build. The observation
subject additionally binds the verifier, service and actual version. The
[controller](verify.mjs) checks the sole active deployment and exact bindings
before and after the run. It compares the platform version with the Worker's
version metadata and the image and build on replies and audits. The recorded
script value hashes Cloudflare's script ETag. This identifies the platform script.
The association with the local package still relies on the trusted upload.

Trust remains in the release operator, build tools and upload, service binding,
remote preview and read-only audit implementation. The private harness also
holds a separate operator capability for capture, interruption, withdrawal and
sealing. It reads the trace back with the audit capability. Edition, original
bytes, workspace handles, keys, receipts and traces remain in Cloudflare.
Historical summaries are unsigned and cannot certify a deployment today.

## Recheck from source

Use [primitives ff5bedb](https://github.com/dot-org-ai/primitives.org.ai/tree/ff5bedb4048f154f615f177c8cde15993c741d11/verification/composition)
and [Builder 02cbd1b](https://github.com/StartupsStudio/sb/tree/02cbd1b25648f4002493e4f9208ac8e81a53ae12/spec/examples/first-five/composition)
with this api.qa revision. Set `PRIMITIVES` and `SB` to absolute checkout
paths and `LEAN` to the checker. The run used Node 22.23.3, pnpm 9.0.0 and
Wrangler 4.112.0. From the api.qa root, run these source-only commands.

```sh
(cd "$PRIMITIVES" && pnpm --filter @graphdl/core --filter digital-specs install --frozen-lockfile --ignore-scripts && pnpm --filter @graphdl/core build)
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck && npm run build
node "$PRIMITIVES/verification/composition/check.mjs"
node examples/composition/baseline.mjs || test "$?" -eq 2
node examples/composition/certify.mjs npm --expand
node examples/composition/certify.mjs gleif --challenge | "$LEAN" --stdin -DwarningAsError=true
node examples/composition/report.mjs
```

Without `TEST_NAME` the last command rechecks the two formal challenges and
historical summaries. With the original private service name it additionally
rebuilds both full manifests and checks them against the historical inputs.
Keep that label private. The command never reads records or grants a new
observation. For a different Test name, use the packaging commands below.

## Repeat in private Test

Use a dedicated, inactive, route-free Cloudflare Test slot of the form
`qa-purchase-test-` followed by 8–14 lowercase letters or digits. The check
reused an existing v1 SQLite namespace at the account's Worker limit. It ran
only the new source program under a separate object prefix. It never invoked
or imported the earlier handler. Check the slot, bindings, absence of routes,
class `PurchaseTest`, migration tag `v1` and availability of the probe name
first. Record the sole previous version as `PRIOR_VERSION`. Use an authorized
isolated account with `CLOUDFLARE_ACCOUNT_ID` set, `WRANGLER` pointing to
Wrangler's JavaScript CLI, and `TEST_NAME` set to the private slot.

```sh
node examples/composition/check.mjs "$TEST_NAME"
SOURCE=npm
node examples/composition/prepare.mjs "$SOURCE" "$TEST_NAME"
```

Set `DIR` from that result. Confirm the staging directory and unchanged
previous deployment. Compare the single Data module and recheck the staged
files immediately before upload.

```sh
(cd "$DIR/owner" && node "$WRANGLER" deploy --config wrangler.json --dry-run --outdir ../out)
cmp "$DIR/owner/composition/select.bin" "$(find "$DIR/out" -name '*.bin')"
node examples/composition/control.mjs "$SOURCE" "$TEST_NAME" "$DIR"
(cd "$DIR/owner" && node "$WRANGLER" deploy --config wrangler.json)
```

Read `VERSION` from the upload and confirm it in the control plane. Run
`node examples/composition/prepare.mjs "$SOURCE" "$TEST_NAME" "$VERSION"`.
The build must match. Set `DIR` to the new directory with the observer, and
record the new subject. Run the preview remotely. The two local ports carry
control traffic only.

```sh
node examples/composition/control.mjs "$SOURCE" "$TEST_NAME" "$DIR" "$VERSION"
(cd "$DIR/probe" && node "$WRANGLER" dev --config wrangler.json --remote --ip 127.0.0.1 --port 14882 --inspector-port 14883)
```

From another shell at the api.qa root with the same settings, run
`node examples/composition/verify.mjs "$SOURCE" "$TEST_NAME" "$DIR" "$VERSION"`.
Each call opens one fresh workspace. A fail or inconclusive result exits
nonzero. Stop the preview. Repeat with `SOURCE=gleif` using the same shared
files. Between two successful GLEIF runs, pass the exact npm subject as one
extra argument to `verify.mjs` and require `refused`.

Stop the preview and confirm the active version is still the one just tested.
Restore with `node "$WRANGLER" rollback "$PRIOR_VERSION" --name "$TEST_NAME" --yes`.
Inspect deployments and the restored version to verify 100% and the original
bindings. A recheck of the old GLEIF target must fail. Rollback leaves isolated
Test records in Cloudflare. No raw data belongs in the proof or handoff.
