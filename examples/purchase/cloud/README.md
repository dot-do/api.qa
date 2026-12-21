# Observe Test delivery across a restart

Use an isolated Cloudflare Test account or namespace. The [owner](owner.mjs)
has no public API. Its HTTP handler always returns 404. Only the operator's
private service binding should reach the Test commands, including provisioning,
revocation, audit and forced restarts. The [probe](probe.mjs) creates a fresh
session and synthetic source in Cloudflare. The [batch probe](batch.mjs)
also holds the independent expectations for ten jobs. The only local traffic
is source upload, control requests and bounded aggregate verdicts.

## Run remotely

Complete the [Node setup](../README.md#run-it) first. Use the intended Test
account with Wrangler 4.112.0. Run from the api.qa root. Choose a fresh
lowercase suffix of 8 to 14 letters or digits. Verify the service and its
probe are unused. Stop on authentication or other lookup errors.

```sh
name="qa-purchase-test-$(node -p "require('node:crypto').randomBytes(6).toString('hex')")"
wrangler deployments list --name "$name"
wrangler deployments list --name "$name-probe"
node examples/purchase/cloud/prepare.mjs "$name"
```

[Assembly](prepare.mjs) copies a fixed list of sources. Only the remote
probe gets the private generator. Verify both generated configurations,
their account, private bindings and disabled public targets. Set `package`
to the printed temporary destination. The original source hash covers
the ordered path, length and bytes of the owner and frozen probe inputs,
including the independent expectations. The [supplemental access check](isolation.mjs)
has its own source hash. Both exclude account, configuration and bundler output.

```sh
wrangler deploy --config "$package/owner/wrangler.json" --dry-run
wrangler deploy --config "$package/probe/wrangler.json" --dry-run
wrangler deploy --config "$package/owner/wrangler.json"
wrangler dev --config "$package/probe/wrangler.json" --remote --ip 127.0.0.1 --port 14872
```

The preview uses the actual private Test service for SQLite storage. Keep
the preview on loopback and preserve `--remote`. Do not run inputs in a
local emulator. With the preview ready, use a second terminal with the
same environment. The [controller](verify.mjs) rechecks the Node receipt
before requesting fresh remote observations. To check just the remote
experiment, omit `--checkout` and the receipt filename.

```sh
receipt=$(mktemp)
node examples/purchase/check.mjs --restart --json > "$receipt"
node examples/purchase/cloud/verify.mjs --checkout "$receipt"
```

Stop the preview after verification. Retain the isolated service and Test
records for recovery until the operator retires them. Do not point an
existing authority at a fresh ledger. On rollback keep the previous reader
paired with its original store. Never promote this Worker to a live route.

## What passed

On December 21 the [pinned source revision](revision.mjs) passed 73 checks
across five forced object restarts. The probe compared boot IDs, settlement
records, grant keys and exact buyer results. A direct grant lost its reply,
then a market retry lost its delivery reply. Both Offers recovered.
The bundle reopened the stored matter. A new order succeeded. Revocation
blocked a new charge and access to an existing result. Three orders had
three grants, three deliveries, one saved matter and 125 simulated cents
in total. Masking the saved record in the observer's view of the otherwise
intact response failed at `fulfillment-1` after 47 successful checks.

**Could another order open the same matter?** The original lookup tried
before the matter existed. A separate 23 checks across two restarts first
confirmed the bundle could open the saved matter. Lookup orders purchased
both before and after the bundle were denied access to that same matter.
A changed tenant or item was also refused. Reads left the inspected record
unchanged. Revocation then blocked the bundle. Substituting the matter for
the older lookup's refusal in the observer failed at `cross-order` after
seven successful checks. Neither negative control changes stored data.
These are order-scoped Test observations under the private operator's
authority. They do not establish authentication or general isolation.

All ten independent definitions lacked a starting capability. With the
versioned additions, each passed 28 checks including refusal, exact result,
changed input, retry after a lost reply and a distinct order. A repeat with
fresh inputs matched. The controller checks these exact expected counts
for this pinned experiment. A changed experiment needs fresh expectations.

The platform authority, source publisher, service binding, audit reader
and remote environment are trusted. The Worker executes JavaScript using
the same grant table. The executable Lean grant runs in Node. The control
response carries no attestation, and a passing Test leaves the production
release unverified.
