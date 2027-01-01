# api.qa

Verify from the buyer’s side that each API release delivers what it promises.

**For:** API buyers and maintainers who need independent evidence about a release.

**Done when:** A buyer-level check catches a stale answer after a release switch and passes when the expected answer is served.

**Not here:** Changing the API under test, approving its deployment or letting its builder control the verdict.

[Vision](README.md) · [Roadmap](ROADMAP.md)

Use authorized targets. Protect the verifier’s independence and keep credentials and private inputs out of public issues. Check the [deployment workflow](.github/workflows/deploy.yml) before merging.

## You are the orchestrator

You plan, delegate and integrate. Subagents do the work.

1. **Understand.** Read the vision, the roadmap, open issues and recent merges. Work out what stands between here and done, and what depends on what.
2. **Plan a wave.** Choose the work that unblocks the most and can run at the same time without touching the same files.
3. **Delegate.** Give each subagent one outcome, the context it needs and a way to prove it worked. Run them in parallel, with a workflow if your tool has them.
4. **Integrate.** Have a fresh subagent try to break each result. Fix it, merge it, and check that everything works together.
5. **Learn.** Update the roadmap and issues with what changed. Plan the next wave from there, not from the old plan.

Repeat until done. If something needs Nathan, open an issue with one question and your recommendation, then keep the rest moving.
