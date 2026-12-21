# Can a buyer retry without losing a second purchase?

API.ht offers lookup access. API.Lawyer adds the right to save a matter.
Both use `grant(payment): Entitlement`. A buyer retries through APIs.ax after
the grant commits but the reply is lost. A later purchase should still get
its own grant, even when two issuers both assign order number O1.

**The grant proof carries over. Checkout recovery has a limit.** A clean
checkout process can record a second simulated charge while returning the
correct grant. The [restart test](restart.test.mjs) passes only if the
verifier catches that failure.

## What the second Offer cost

[The comparison](purchase.test.mjs) checks a release with one Offer
and a release with both. Only the Offer data and the verifier's independent
[buyer requirements](requirements.json) differ. The second Offer fits the
two-issuer model agreed in advance.

| Local Test | Observations | Orders | Simulated charges | Grants | Access handoffs |
| --- | ---: | ---: | ---: | ---: | ---: |
| API.ht | 10 | 4 | 4 | 4 | 4 |
| API.ht and API.Lawyer | 19 | 8 | 8 | 8 | 8 |

The comparison requires identical checkout code, verifier code, resolved grant
contract, compiled plan and Lean challenge. The initial integration needed a
shared adapter, an access capability, a Lean key function and verifier logic.
Adding the second Offer needed none of those changes. This measures reuse of
one obligation. It says nothing about the cost of verifying an unseen Product.

## Run it

Use Node 22.23.3, npm, pnpm 9 and Lean 4.24.0. Start at the api.qa root.
Use reviewed checkouts of [Startup Builder `4ebb07b`](https://github.com/StartupsStudio/sb/tree/4ebb07be92ffde25868235eac80d8823e7d405ae/spec/examples/first-five/purchase)
and [primitives `f8a270a`](https://github.com/dot-org-ai/primitives.org.ai/tree/f8a270a64050c8a5b9f4a5fb6131df7febe6e70e/verification/implicit)
as siblings. For a different layout, set `SB` and `PRIMITIVES` to absolute
paths. Set `LEAN` to the absolute path to the executable if needed.

```sh
export SB="${SB:-$(cd ../sb && pwd)}"
export PRIMITIVES="${PRIMITIVES:-$(cd ../primitives.org.ai && pwd)}"
(cd "$PRIMITIVES" && pnpm install --frozen-lockfile && pnpm --filter @graphdl/core build)
npm ci
npm run build
node examples/purchase/check.mjs --expand
node examples/purchase/check.mjs
node --test examples/purchase/*.test.mjs examples/order-retry/*.test.mjs
```

`--expand` shows the resolved GraphDL rules and their sources. The purchase
section shows the extra binding required by the Builder profile. Viewing it
keeps the source compact. Setting `grantKey` to `order` explicitly changes
the origin and definition digest even though the effective key stays the
same. Removing the field restores inheritance. This profile supplies the
purchase rule separately from the Digital Specs grant plan.

## Check a proposed change

```sh
node examples/purchase/check.mjs --proposal local
```

Expect exit 1. The two requests are tenant, issuer, local number and attempt.

| Proposal | Buyer example | Expected | Actual |
| --- | --- | --- | --- |
| `attempt` | Retry T/A/O1 with P2 after P1 | reuse | insert |
| `tenant` | Buy T/A/O2 after T/A/O1 | insert | reuse |
| `local` | Buy T/B/O1 after T/A/O1 | insert | reuse |

[The challenge builder](proof.mjs) uses only reviewed sources and a closed set
of choices. For each bad choice Lean checks both the negation of correctness
and the concrete mismatch shown to the buyer. This preview verifies a proposed
mapping alone. The adapter accepts only `order`.

## Inspect and replay

```sh
receipt=$(mktemp)
node examples/purchase/check.mjs --json > "$receipt"
node examples/purchase/check.mjs --replay "$receipt"
node examples/purchase/check.mjs --challenge | "${LEAN:-lean}" --stdin -DwarningAsError=true
node --test examples/purchase/restart.test.mjs
```

The [receipt](report.mjs) binds the release, buyer requirements, resolved
contract, plan, checkout, grant program, verifier and Node/SQLite versions.
Replay checks the subject, reruns Lean and grades the recorded observations
without invoking checkout. It ignores the saved verdict. A missing charge
history makes checkout inconclusive while the theorem stays proved. A
duplicate charge fails. A changed subject requires a new run.

The default check exits 0 for a proved binding and all scheduled Test
observations passing. A refutation, failed observation or invalid input exits
1. Inconclusive evidence or an unavailable Lean checker exits 2. Expansion
and challenge export only print artifacts. These unsigned observations are
locally reproducible and can be fabricated by a party controlling the host.
Child processes share local filesystem access.

## Where the proof stops

- **Proved.** [The existing transaction](../implicit/README.md#what-the-transaction-proves)
  and [order rule](../order-retry/README.md) compose with the actual
  `purchaseKey` function from Builder. For every pair of purchases and
  attempts in this model, grant status and counts distinguish a retry from
  a different purchase. Start with an empty ledger and two serial, authorized
  and settled requests under the stated SQL assumptions. The first commits
  and loses its reply. The second completes. A and B are fixed issuer tags.
  Purchase identity is an input.
- **Observed.** [The schedule](schedule.mjs) also covers a changed price, a
  precommit interruption, a second tenant and revocation after quoting.
  [The verifier](observe.mjs) drives a private Test checkout per tenant,
  requests its history separately and reopens the shared grant database
  read-only after each command. [The judge](judge.mjs) checks the accepted
  quote, grant reference, receipt, reservation release, simulated charge,
  actual grant rows and access handoff. The checkout supplies its own history.
- **Open.** No proof covers the JavaScript host, serialization, the database
  engine, authority or actual payment. No Product lookup, matter storage or
  deployed release was observed. The release stays unverified.

## Next acceptance check

Keep the grant ledger, discard checkout and relay the same accepted order.
Today the old checkout records a direct charge and a fresh checkout records a
marketplace charge. The grant returns `reuse` and only one row remains.
The judge rejects the rewritten order history at `lookup/retry`.

Platform needs to recover the original accepted terms, authority, settlement
and receipt by purchase reference. Check that a retry across a restart
returns the original receipt without a second charge. Verify a distinct new
purchase can still commit. Separately observe each promised Product result
in an isolated Cloudflare environment.
