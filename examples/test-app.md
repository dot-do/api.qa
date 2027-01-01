# api.qa Test GitHub App

The [service](test-app.mjs) reads a protected Test policy, runs the [durable verifier](worker.md) and publishes **api.qa / Test behavior** on one fixture repository. It accepts signed check suite deliveries or polls open pull requests. It can write real GitHub checks. It cannot approve a release.

## Scope

The [GitHub adapter](test-github.mjs) pins `dot-do/preview-verification-test` and numeric repository ID `1501210163`. Polling accepts same-repository PR heads targeting `main`. It reads at most 100 open PRs and 100 check runs per suite. Keep the fixture small. The App never follows a URL, command or expected value from a candidate.

Install the private App on this repository alone, independently of platform.do. Give it Checks write permission and, for [polling open PRs](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests), Pull requests read. The service requests a [repository-scoped installation token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) with just those permissions. Keep the Test check out of release and branch protection rules.

## Run locally without publishing

Use a trusted checkout with Node 22.23.3, the api.qa dependencies and sibling checkouts of primitives.org.ai, platform and dotdo. Build the sibling digital-specs dependencies. In the api.qa root run

```sh
npm run build
node --test examples/test-app.test.mjs examples/worker.test.mjs
```

These tests use synthetic credentials and an in-memory GitHub transport. Set `PREVIEW_RUNTIME_BUNDLE` to an approved dotdo bundle to test the real Gherkin parser. The tests pin the bundle digest independently.

## Run the live Test service

Run one scheduler per database. Put all configuration outside the candidate checkout, either in the service environment or in an absolute JSON file with mode 0600 selected by `API_QA_TEST_CONFIG`. The JSON file uses the same uppercase keys and replaces the environment. Keep the private database directory at mode 0700.

| Setting | Operator input |
| --- | --- |
| `GITHUB_APP_ID`, `GITHUB_INSTALLATION_ID` | The api.qa App and its installation on the fixture |
| `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_ID` | The repository name and numeric ID pinned above |
| `GITHUB_PRIVATE_KEY_FILE` | Absolute path to the api.qa App RSA PEM, mode 0600 |
| `PREVIEW_RUNTIME_BUNDLE`, `PREVIEW_RUNTIME_DIGEST` | Approved dotdo runtime file and independently reviewed SHA-256 |
| `REGISTRY_ORIGIN`, `REGISTRY_SECRET` | Private platform registry origin, such as `http://127.0.0.1:8765`, and a distinct shared registry key of at least 32 characters |
| `CHECKS_DATABASE` | Absolute SQLite file in private, persistent api.qa storage |
| `POLL_SECONDS` | At least 5 for polling. Defaults to 30 without webhooks and 0 with webhooks |
| `GITHUB_WEBHOOK_SECRET`, `PORT` | Optional independent webhook secret and loopback port. Default port 8766 |

```sh
API_QA_TEST_CONFIG=/private/operator/api-qa-test.json node examples/test-app.mjs
```

With polling alone, leave the webhook disabled. The service opens no listening socket. With webhooks, subscribe to `check_suite` and forward signed POSTs to `/github/checks` over a protected HTTPS ingress. The receiver authenticates the original bytes and limits the body to 1 MiB. The initial webhook and polling share one durable job. A signed `rerequested` delivery gets its own job. GitHub polling alone detects new commit heads only.

The worker saves a separate Ed25519 observation key next to the database. The platform receives only authenticated registry requests. Never copy the verifier database, App key, webhook secret or observation key into the preview.

## Interpret a run

The reporter looks up the App's [check suite](https://docs.github.com/en/rest/checks/suites) for the exact commit. If polling finds none, it starts an in-progress [check run](https://docs.github.com/en/rest/checks/runs) for that PR head and uses the resulting suite. Before retrying a create after an interrupted response, it reconciles the external ID against existing runs. This is recovery for a single scheduler. GitHub and SQLite do not share a transaction.

The verifier binds the approved `homes-update` profile to `fixtures/homes.mdx`, `homes.test`, the exact SHA, runtime, deployment and current generation. It checks the HTTP listing, source isolation, MCP listing, approved scenario and MCP reply. Failed promises include line annotations when the parser can supply them. No raw candidate bodies or credentials appear in the GitHub summary.

Collection retries every three seconds for up to five minutes. Immediately before completion the reporter rechecks the signature, registry and observation age. Inconclusive evidence at the deadline reports failure. A completed GitHub check records a historical Test observation. It does not remain a live assertion after the preview changes or expires. Push a new head for a fresh poll-mode check.
