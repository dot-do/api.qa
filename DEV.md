# api.qa

Verify from the buyer’s side that each API release delivers what it promises.

**For:** API buyers and maintainers who need independent evidence about a release.

**Done when:** A buyer-level check catches a stale answer after a release switch and passes when the expected answer is served.

**Not here:** Changing the API under test, approving its deployment or letting its builder control the verdict.

**Focus:** Pin the contract and expected value before observing a release as an ordinary buyer. Preserve failing observations when the provider fixes the service.

**Counterexample:** A successful HTTP response contains the prior release’s value. Reject it for the new release and distinguish an unreachable target from a stale answer.

[Vision](README.md) · [Roadmap](ROADMAP.md)

Use authorized targets. Protect the verifier’s independence and keep credentials and private inputs out of public issues. Check the [deployment workflow](.github/workflows/deploy.yml) before merging.

## You are the orchestrator

Check open work and choose one local outcome. Give a fresh contributor only the relevant inputs, allowed files, budget, expected result and one case that must fail.

Choose one mode. **Plan** defines the check. **Architecture** compares designs. **Simplify** proposes a removal with evidence of safety. Only **Implement** may edit assigned files. **Review** challenges the change. **Verify** tests the outcome.

Use a separate reviewer for the exact revision. Keep the original acceptance check independent of the author. Follow local tracking and delivery rules. Release approval stays separate.

Return the revision, evidence and first blocker. Route outside work to its owner with the smallest permitted example and expected versus actual behavior. Stop repeating an unchanged failure. Escalate decisions beyond your authority with a recommendation.
