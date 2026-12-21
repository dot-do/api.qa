# What did we verify?

This local example checks the [implicit GraphDL definitions and their compiled
Digital Specs](https://github.com/dot-org-ai/primitives.org.ai/tree/7086e8ee2f3387a63ae01f2433b36482a7204503/verification/implicit).
The result names a property, a subject and the evidence for that claim.

| Question | Result for the example | Scope |
| --- | --- | --- |
| Does the grant model satisfy its contract? | **Proved** in Lean 4.24.0 | Every finite sequence of atomic requests from any safe starting ledger. |
| Do the implementations match the pinned observations? | **49 of 49 passed** | 8 email, 11 enrichment and 30 grant probes, including real SQLite reads. |
| Does every execution of this implementation refine the model? | **Unproved** | The JavaScript interpreter, SQLite and concurrency assumptions still need a refinement argument. |
| Is a deployed release running that implementation? | **Unobserved** | Local synthetic inputs, no remote service, no signed attestation. |

## Reproduce

Use Node 22.15+ with `node:sqlite`, pnpm 9, npm and
[Lean 4.24.0](https://github.com/leanprover/lean4/releases/tag/v4.24.0).
Set `LEAN` to the executable path if `lean` on your PATH is a different version.
Use a reviewed checkout of the candidate. This example executes its local
JavaScript in child processes. They share the user's filesystem access.

Start in the api.qa repository with the primitives checkout as a sibling.
Set `PRIMITIVES` to its absolute path for a different layout. A fresh checkout
should use primitives commit `7086e8ee2f3387a63ae01f2433b36482a7204503`.

```sh
export PRIMITIVES="${PRIMITIVES:-$(cd ../primitives.org.ai && pwd)}"
(cd "$PRIMITIVES" && pnpm install --frozen-lockfile && pnpm --filter @graphdl/core build)
npm ci
npm run build
node --test examples/implicit/*.test.mjs
node examples/implicit/check.mjs
```

Keep the report outside the checked program directories. Replay reads the
local program bytes, checks the subject, recomputes the grades and runs Lean
again without executing any candidate requests. To check the generated proof
separately, pass it directly to Lean.

```sh
receipt=$(mktemp)
node examples/implicit/check.mjs --json > "$receipt"
node examples/implicit/check.mjs --replay "$receipt"
node examples/implicit/check.mjs --challenge | "${LEAN:-lean}" --stdin -DwarningAsError=true
```

Exit 0 means the selected model and all scheduled local checks passed. Exit 1
means a failed check, a refutation or invalid input. Exit 2 means an
inconclusive result, including unavailable proof tooling or missing evidence.
An implementation proof and a deployment observation are outside this gate.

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

## What the theorem says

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

To claim formal verification for the running implementation, establish a
checked correspondence from its input decoding, transaction, failure paths
and returned receipts to the model, including the assumed serialization and
authority boundary. Bind that result to the build and independently identify
the deployed release before making a deployment claim.
