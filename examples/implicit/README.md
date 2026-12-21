# What did we verify?

This example starts with [three implicit GraphDL definitions](https://github.com/dot-org-ai/primitives.org.ai/tree/f8a270a64050c8a5b9f4a5fb6131df7febe6e70e/verification/implicit).
Digital Specs compiles their obligations. api.qa pins the resolved contracts,
checks the implementations locally and asks Lean to check two distinct claims.

| Question | Result for these revisions | Scope |
| --- | --- | --- |
| Does the grant model satisfy its contract? | **Proved** | Every finite sequence of atomic requests from any safe ledger. |
| Does the selected Lean transaction implement that model? | **Proved with `--transaction`** | Command order, arguments, effects, exit codes and JSON results under the [specified SQL semantics](./Transaction.lean). |
| Do the implementations match the pinned observations? | **49 of 49 passed per run** | 8 email, 11 enrichment and 30 grant checks, including independent SQLite reads. |
| Does the whole host implement the model? | **Unproved** | JSON transport, Lean I/O, the Node bridge and the actual database remain outside the proof. |
| Is a deployed release running this implementation? | **Unobserved** | Local synthetic inputs and an unsigned receipt. |

The default runs the original Node grant implementation. `--transaction` uses the
[reviewed Lean program](https://github.com/dot-org-ai/primitives.org.ai/blob/f8a270a64050c8a5b9f4a5fb6131df7febe6e70e/verification/implicit/transaction/Program.lean)
for grants. Both paths run the same verification profile. The email and
enrichment checks supply observations only.

## Reproduce

Use Node 22.16+ with [SQLite transaction state](https://nodejs.org/api/sqlite.html#databaseistransaction),
pnpm 9, npm and [Lean 4.24.0](https://github.com/leanprover/lean4/releases/tag/v4.24.0).
Set `LEAN` to the absolute path of that executable if needed. Use a reviewed
checkout of the candidate. Child processes share the user's filesystem access.

Start in api.qa with primitives commit `f8a270a64050c8a5b9f4a5fb6131df7febe6e70e`
as a sibling. Set `PRIMITIVES` to its absolute path for a different layout.

```sh
export PRIMITIVES="${PRIMITIVES:-$(cd ../primitives.org.ai && pwd)}"
(cd "$PRIMITIVES" && pnpm install --frozen-lockfile && pnpm --filter @graphdl/core build)
npm ci
npm run build
node --test examples/implicit/*.test.mjs
node examples/implicit/check.mjs
node examples/implicit/check.mjs --transaction
```

Keep the receipt outside the checked program directories. Replay checks the
local bytes and selected runtime, recomputes the grades and reruns Lean.
It sends no requests. To check the generated theorem independently, pass the
challenge directly to Lean. Omit `--transaction` throughout for the Node run
and the abstract model alone.

```sh
receipt=$(mktemp)
node examples/implicit/check.mjs --transaction --json > "$receipt"
node examples/implicit/check.mjs --transaction --replay "$receipt"
node examples/implicit/check.mjs --transaction --challenge | "${LEAN:-lean}" --stdin -DwarningAsError=true
```

Exit 0 requires the selected proofs and all scheduled local checks to pass.
Exit 1 means a failed check, refutation or invalid input. Exit 2 means an
inconclusive result, including unavailable proof tooling or missing evidence.
Neither exit 0 nor a saved verdict establishes a whole-system or deployment claim.

## How the evidence connects

1. [The pins](./pins.json) identify the full resolved contract and compiled
   steps for the base definition, the seven-day email refinement and the
   alternate company provider. Changing the provider moves the contract pin
   only. The seven-day rule moves both pins. [The verifier](./definitions.mjs)
   recomputes each digest before sending any requests.
2. [The coverage map](./coverage.mjs) associates every generated assertion
   with independently chosen probes. All 17 assertions must match, including
   the four email rules repeated on the enrichment output. Each
   `verdict.claims[]` entry identifies its scenario, operation, probe IDs,
   their combined outcome and any corresponding Lean fields. This is a
   reviewed interpretation of the three definitions. A new rule needs a
   meaningful independent check before its pin can be approved.
3. [The pinned profile](./profile.mjs) supplies the inputs and expected
   replies. [The observer](./observe.mjs) runs api.qa's `verifyPinnedSpec`
   with a local transport. Every invocation uses a separate Node process.
   The verifier opens its own read-only SQLite connection to check effects.
   The example target is synthetic. No request leaves the machine.
4. [Replay](./report.mjs) checks the compiled code, example files, lockfiles,
   contract and profile pins, Node and SQLite versions. It ignores saved
   verdicts and applies api.qa's `judgeExpect` to the recorded observations.
   Changed subjects, duplicate probes and reordered observations are invalid.
   A missing or truncated observation cannot pass. These digests detect drift.
   Anyone able to replace the entire local receipt can fabricate observations.

## What the model proves

The implementation reads an eight-row table indexed by permission for the
tenant, settlement and prior grant. [The proof driver](./proof.mjs) accepts
only those eight choices from the candidate and constructs a Lean definition.
The verifier owns [the transition semantics, policy and theorem](./Grant.lean).

`verifiedGrant : Guarantee candidate` proves the table agrees with the policy.
For arbitrary string keys and any ledger with at most one grant per tenant and
payment, every finite sequence preserves that invariant. An eligible request
leaves exactly one grant. Retrying gives the same ledger, other keys stay
unchanged, and ineligible requests are denied without effect. The checker
requires the reported axioms to be exactly `propext` and `Quot.sound`.
A different decision produces a witness and a checked negation of the
guarantee. The tests change each of the eight rows in turn.

The model treats committed requests as atomic and a pre-commit crash as no
step. A lost reply may lead to another request. It assumes the supplied
identity and settlement facts, and says nothing about eventual delivery.
The [local checks](./check.test.mjs) exercise both process exits, six competing
writers and the 16 combinations of tenant match, authorization, settlement
and prior state. These are finite observations. In one negative control, a
changed application reports a reuse as an insert. The same table still
passes Lean while api.qa fails the reply.

## What the transaction proves

The [transaction checker](./transaction.mjs) pins the exact executable Lean
source and checks the launcher, ledger setup and Node bridge before a run or
replay. It constructs the decision table from the same eight validated choices
as the model check. Exporting a challenge only needs the program and table.
The verifier supplies [its own expectations](./Transaction.lean) for the
permitted SQL commands and their meaning.

`verifiedTransaction : TransactionRefines` applies to the `GrantProgram.grant`
function used by the running Lean path. For any well-formed request and each
of three outcomes, it proves agreement with the reference ledger and result.

| Outcome | Durable effect | Result |
| --- | --- | --- |
| Normal | Apply the policy once | Exact JSON value for deny, insert or reuse, with the key on success. |
| Stop before commit | Keep the original state | Exit 75 without a reply. |
| Lose the reply after commit | Apply the policy once | Exit 76 without a reply. |

Induction extends the result to arbitrary finite serial histories, including
retries. A ledger starting with at most one grant per tenant and payment
preserves that property. The proof checker requires precisely `propext`,
`Classical.choice` and `Quot.sound` for this theorem. The receipt records the
source and challenge digests, theorem, checker, axioms, scope and assumptions.

A [negative control](./transaction.test.mjs) changes only the receipt on reuse.
The SQL and decision table stay correct. Lean then checks a
[counterexample](./RetryCounterexample.lean) to `TransactionRefines` for an
already granted payment. An unauthorized change to the program or the host
also fails the source check before execution.

## What the SQLite test observes

A separate [bridge test](./bridge.test.mjs) records calls at the SQLite
boundary and checks the ledger through an independent read-only connection.
It forces a real commit failure with a deferred foreign key. SQLite accepts
the insert, rejects the commit and keeps the transaction open. The host
issues a rollback and both the grant and audit tables remain empty. The
test then exercises both process exits and a retry on the same database.
Only one committed audit entry remains, and the retry returns `reuse`.

Run `node --test examples/implicit/bridge.test.mjs` to reproduce this trace.
It is a separate test outside the 49 observations. The formal semantics
assume successful SQL commands and cover the two specified interruptions.
A rejected SQL statement is outside the theorem.

## What remains open

The proof starts at a well-formed Lean JSON value with supplied authority
and settlement facts. It ends at a command program interpreted under the
specified SQL semantics. Using it for a service requires separate evidence.

- The toolchain, JSON transport, Lean I/O loop and
  [SQLite bridge](https://github.com/dot-org-ai/primitives.org.ai/blob/f8a270a64050c8a5b9f4a5fb6131df7febe6e70e/verification/implicit/transaction/host.mjs)
  must faithfully execute commands, bind keys, report reads and deliver replies.
- Concurrent database operations must admit a serial order with the assumed
  reads, atomic commit, rollback and durability. Check complete histories
  with competing writers, failed commits and interrupted replies together.
  The current process-exit tests cover selected cases. They cannot establish
  arbitrary storage behavior, power-loss recovery or eventual delivery.
- Verify identity and settlement at their sources. Tie the checked inputs and
  runtime to a build and independently identify the deployed release before
  making a deployment claim.

For these reasons `implementationProof` stays `unproved` and `deployment`
stays `unobserved`, even when `grantTransaction.status` is `proved`.
