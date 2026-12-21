# Can a buyer retry without losing a second purchase?

API.ht offers lookup access. API.Lawyer adds the right to save a matter.
Both use `grant(payment): Entitlement`. A buyer retries through APIs.ax after
the grant commits but the reply is lost. A later purchase should still get
its own grant, even when two issuers both assign order number O1.

**A fresh checkout can recover the original receipt.** In the restart trial,
eight purchases produced eight simulated charges, grants and access handoffs
across 19 process restarts. The [memory control](restart.test.mjs) retains
only the grant ledger and demonstrates how one correct grant can hide a
second charge. A [separate Cloudflare Test](cloud/README.md) observes the
actual lookup and saved matter using synthetic records.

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
Use reviewed checkouts of [Startup Builder `d7a52e1`](https://github.com/StartupsStudio/sb/tree/d7a52e1080dbede4d1c5a36b1ddb5f4d9f0c2a30/spec/examples/first-five/purchase),
[Platform `8478f5b`](https://github.com/dot-do/platform/tree/8478f5b4ad17a9aa4c362d813ff68ed76e74987b/spec/examples/settlement)
and [primitives `f8a270a`](https://github.com/dot-org-ai/primitives.org.ai/tree/f8a270a64050c8a5b9f4a5fb6131df7febe6e70e/verification/implicit)
as siblings. For a different layout, set `SB`, `PLATFORM` and `PRIMITIVES` to absolute
paths. Set `LEAN` to the absolute path to the executable if needed.

```sh
export SB="${SB:-$(cd ../sb && pwd)}"
export PLATFORM="${PLATFORM:-$(cd ../platform && pwd)}"
export PRIMITIVES="${PRIMITIVES:-$(cd ../primitives.org.ai && pwd)}"
(cd "$PRIMITIVES" && pnpm install --frozen-lockfile && pnpm --filter @graphdl/core build)
npm ci
npm run build
node examples/purchase/check.mjs --restart --expand
node examples/purchase/check.mjs --restart
node --test examples/purchase/*.test.mjs examples/order-retry/*.test.mjs
```

`--expand` shows the resolved GraphDL rules and their sources. The purchase
section shows the extra binding required by the Builder profile. Viewing it
keeps the source compact. Setting `grantKey` to `order` explicitly changes
the origin and definition digest even though the effective key stays the
same. Removing the field restores inheritance. This profile supplies the
purchase rule separately from the Digital Specs grant plan.

## Read the guarantee catalog

The [catalog](guarantees.json) gives each claim an origin, scope, assumptions,
exclusions and a failing example. The verifier owns the obligations. The
Builder definition cannot remove one. The resolved grant names its inherited
rules. Purchase identity comes from the purchase profile. Selecting the
restart trial adds settlement and delivery requirements. A grant declaration
alone never promises to charge or fulfill an order.

| Guarantee | Formal check | Observation |
| --- | --- | --- |
| `grant-transaction@1` | `verifiedTransaction` checks the executable Lean grant and replies under the SQL model | Node transaction and ledger |
| `order-identity@1` | `verifiedBinding` checks the actual Lean key for a lost reply and a second request | Direct and relayed orders |
| `settlement-recovery@1` | `verifiedRecovery` checks the eight runtime decisions and a serial model | Independent journal read after every restart |
| `access-handoff@1` | Open | Rights and release of each hold |
| `buyer-result@1` | Open | Separate [private remote probe](cloud/README.md) |

The first four rows share one checkout trace. Missing evidence withholds
trace conformance for all four. A proved theorem stays proved. The local
receipt leaves the fifth row unobserved. The remote controller can add a
fresh observation while retaining the local formal results. It checks the
saved matter against both earlier and later lookup orders.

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
node examples/purchase/check.mjs --restart --json > "$receipt"
node examples/purchase/check.mjs --restart --replay "$receipt"
node examples/purchase/check.mjs --restart --challenge | "${LEAN:-lean}" --stdin -DwarningAsError=true
node --test examples/purchase/restart.test.mjs
```

The [receipt](report.mjs) binds the release, buyer requirements, resolved
contract, plan, checkout, grant program, verifier and Node/SQLite versions.
Restart also binds the catalog, settlement source, policy table and both
reviewed remote source digests. Replay resolves the contract again, rechecks Lean and
grades the recorded observations
without invoking checkout. It ignores the saved verdict. A missing charge
history makes checkout inconclusive while the theorem stays proved. A
duplicate charge fails. A changed subject requires a new run.

The default uses memory checkout. `--restart` uses the Platform owner.
Exit 0 requires the selected proofs and checkout schedule to pass. A refutation, failed observation or invalid input exits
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
  actual grant rows and access handoff. In restart mode the observer also
  reads the complete settlement journal from a separate read-only connection
  and compares it with every prefix of the expected history.
- **Open.** No proof covers the JavaScript host, serialization, database
  engine, authority issuer, external payments or business results. The private
  Test observations are unsigned. The release stays unverified.

## Settlement and recovery

[The settlement challenge](settlement.mjs) restricts the Platform table to
eight cells and three decision labels. Lean compares it with an independent
[specification](Settlement.lean). Starting with a consistent book and any
finite serial history, each purchase has zero or one debit. A paid receipt
is preserved. A normal authorized retry recovers that original receipt even
when a new charge would be ineligible. Withdrawing authority denies use.
An interruption before commit leaves the book unchanged. The two-request
theorem also checks grant status and counts under the order assumptions.

The model treats a receipt as an opaque value representing all accepted
terms. Correct purchase identification, equal terms, the authority and
eligibility inputs, and atomic persistence of the simulated debit with the
receipt remain assumptions. The [policy checks](settlement.test.mjs) include
four changed tables. Each has a checked refutation with the mismatched cell.
The model allows an interruption between payment and delivery. Recovery
requires another authorized attempt.

The next production question is how an independent observer reconciles
a provider debit with the receipt if a process stops between the provider
response and its local write. This Test keeps both in one database event.
