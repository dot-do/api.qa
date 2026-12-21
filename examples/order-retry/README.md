# Can a buyer retry without losing a second purchase?

A grant for order `O1` in tenant `T` commits. The reply disappears. On the
next request, the buyer should get the existing grant for that purchase or a
new grant for a different purchase. A rule that deduplicates everything
would also suppress legitimate orders.

This example reuses [the checked grant transaction](../implicit/README.md#what-the-transaction-proves).
It adds one [composition theorem](./OrderRetry.lean) about the choice of key.
The transaction itself stays unchanged.

## The rule

Which assignments of `(tenant, payment)` keys give the expected second
reply and both grant counts for **every pair** of accepted orders and
attempts? Lean proves these two conditions are necessary and sufficient.

1. The same purchase must keep its key across retries, even when a channel
   relays it under another delivery ID.
2. Different purchases must have different keys, including when two issuers
   reuse a local order number.

`OrderRetry.reusable` proves the rule for any assignment that gives distinct
purchases distinct keys and ignores delivery attempts. `acceptsOrder` uses
tenant, order issuer and issuer-local order number. Its two single-character
issuer tags demonstrate one way to avoid collisions in this model. They have
no meaning at a payment provider.

## Try to break it

Start with issuer A's order `O1` on attempt `P1`. Keep tenant `T` and
send attempt `P2`. The three columns show the second grant status.

| Key used inside the tenant | Same A order O1 | New A order O2 | New B order O1 |
| --- | --- | --- | --- |
| Issuer and order number | reuse | insert | insert |
| Attempt ID | **insert** | insert | insert |
| One key per tenant | reuse | **reuse** | **reuse** |
| Local order number alone | reuse | insert | **reuse** |

Bold entries violate the buyer expectation. Lean proves the negation of
correctness for each of the last three assignments. This table illustrates
the theorem. The proof quantifies over arbitrary orders and attempts.

## Replay

Use [the existing setup](../implicit/README.md#reproduce) with Lean 4.24.0,
Node 22.23.3 and primitives [`f8a270a`](https://github.com/dot-org-ai/primitives.org.ai/tree/f8a270a64050c8a5b9f4a5fb6131df7febe6e70e/verification/implicit).
From the api.qa root run

```sh
node --test examples/order-retry/order-retry.test.mjs
```

The [test](./order-retry.test.mjs) pins the upstream challenge digest,
checks the proof with warnings as errors and checks the reported axioms for
all seven named results. To inspect and check the combined proof separately,
run these commands in a shell with the same environment.

```sh
proof=$(mktemp)
node examples/implicit/check.mjs --transaction --challenge > "$proof" &&
  cat examples/order-retry/OrderRetry.lean >> "$proof" &&
  "${LEAN:-lean}" --stdin -DwarningAsError=true < "$proof"
```

## Limits

The initial ledger is empty. Two already authorized and settled requests
run serially under the assumed SQL semantics. The first commits and loses
its reply. The second completes normally. The observation checks the first
exit, the second reply's status and the row count at each key. For a retry,
both counts read the same row.

The order identity is supplied independently of the grant key. Defining
both from the attempt ID would hide the error. Key equality alone cannot
establish the correct tenant, authority, accepted terms, any movement of money
or delivery. A real integration must show how the checkout and its adapters
preserve the order identity. Split payments, multiple rights per order,
refunds, concurrent execution, storage failures and deployment are outside
this example. No application definition is compiled here.
