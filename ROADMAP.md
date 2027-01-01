# api.qa roadmap

Verify from the buyer’s side that each API release delivers what it promises.

[Overview](README.md) · [Orchestrator brief](DEV.md)

## Catch an old answer after a release switch

- [ ] Pick an authorized test endpoint with two known release revisions. Choose a buyer-visible value that changes between them. Pin the expected result and contract before the switch, independently of the service builder.
- [ ] Request the current answer with ordinary buyer access. After switching to the new release, deliberately serve the old value from the test endpoint. Require the check to fail even with a successful HTTP status.
- [ ] Serve the corrected value and rerun the same check. Preserve the failed observation alongside the passing one. Verify that an explicit request for the older edition still accepts its promised answer when supported.

## Make the verdict useful

- [ ] Include the target, revision, expected and observed results, check version and contract digest in replayable evidence. Redact credentials and private response fields.
- [ ] Exercise the [pinned CI checks](docs/ci.md) with a mismatch and an unreachable target. Both must block a passing result while reporting different causes.
- [ ] Check that a local replay cannot replace an independent attestation. Keep signing authority and the expected results outside the builder’s control.

The [design](DESIGN.md) describes the trust boundary. The [self-test](SELF-TEST.md) demonstrates the verifier on its own interface. A provider’s release needs its own evidence.
