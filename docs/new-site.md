# The new api.qa site

How it's built, what has to happen before it goes live, and what to turn on as the
backend catches up. The design rules are in `.agents/context/DESIGN.md`.

## To go live

- [ ] **It's merged with a merge commit.** This has the 0.4.4 checker (#11) and the
      site together. Live already runs 0.4.4, and `deploy.yml` deploys every push to
      `main`, so merging this puts the site live. A merge commit also closes #11.
- [ ] **JavaScript and CSS files are OK.** The old design rules said no to both.
      The site needs them: 49 KB compressed on every page, plus 126 KB for the 3D
      letter, loaded only when someone scrolls near it.
- [x] **The terms and privacy text is signed off.** It's in `src/site/docs.ts`,
      under `LEGAL`.
- [ ] `npm test` and `npm run typecheck` pass.
- [ ] After the deploy: `curl https://api.qa/api.qa` still says A+, 10 of 10,
      `/health` says 0.4.4, and `/`, `/apis.ax`, `/_site/site.js` and
      `/og/home.png` all load. If something's wrong, `npx wrangler@4 rollback` puts
      the last version back.

Nothing else has to be ready. Whatever the service doesn't do yet is switched off.

## Turn these on later

Each switch is one line in `src/site/launch.ts`. While it's off, the page says the
honest version.

| Switch | Turn it on when | While it's off |
|---|---|---|
| `monitors` | A monitor has a secret. You get it when you create one, and it's needed to read, change or delete it. Alert addresses are never sent back, and there's no public list. | No page sends anyone to `/monitors`. The button is an email to team@do.industries |
| `checkout` | `/offers/attested-run` has a `checkoutUrl` that takes a payment. A paid report is stored with no expiry at an address of its own, such as `/{domain}/{digest}`. (`ReportCache.getByDigest` exists, but no route uses it.) | Both paid plans' buttons are an email to team@do.industries |
| `rejudge` | npm has a version of `autonomous-qa` that can `rejudge` a report from this checker. 0.1.0 can't. | The command isn't shown |
| `publishedKey` | api.qa's public key is at a fixed address, and `verifyAttestation` accepts only that one. | We say it's signed and that the real one is always at api.qa |

`test/site.test.ts` covers both states.

## Changing the backend

The pages take a `VerificationReport`, and TypeScript checks them against it. If
you rename a field, `npm run typecheck` shows every line that used it.

**Safe, and tested:** add, remove or rename a check, add checks that don't score,
add fields, leave out `gradeNotes`, `evidence`, `checks` or `seed`, and add grades
such as A-.

**These need new words too:**

- **A check that's new or changed.** The report shows your `title` and `detail`
  until it has an entry in `src/site/checks.ts` (the short answers) and
  `src/site/guide.ts` (its page). The home page, `/checks` and the docs say "ten".
- **How points become a grade, or what caps it at a C.** The home page and `/how`
  explain both.
- **An evidence `role`.** Labels such as "as an agent" depend on
  `probe:root-as-*`.

## What changed in the Worker

- **New addresses:** `/checks`, `/checks/{name}` (13 of them), `/how`, `/docs`,
  `/pricing`, `/legal`, `/robots.txt`, `/sitemap.xml` and `/og/{domain}.png`. Each
  page is HTML for a browser and markdown for everything else.
- **New HTML** for `/`, `/{domain}` and errors.
- **A report's markdown has new words.** The home page shows it as "what curl
  gets", so both come from `markdown()` in `src/site/pages.ts`. The command line
  tool still prints the old one (`src/render.ts`).
- **A check that's still running shows a page.** A browser gets the top of the
  report page after a third of a second, and the report on the same page when it's
  done. Crawlers and link previews wait for the whole page.
- **When nothing answers, people get a page that says so,** because it's usually a
  typo. The JSON still has the F.
- **`Vary: accept`** on every answer. Without it, going back in a browser can show
  the JSON.
- **The home page keeps itself current.** `sample:{domain}` in KV holds the last
  report on apis.ax, api.qa and example.com, with no expiry. Until there's one, it
  shows the reports in `src/site/samples.json`.

**The same as before:** `/llms.txt`, `/.well-known/agents.json`, `/icp.json`,
`/openapi.json`, `/health`, `/self`, every POST, and the JSON for a report.

## Where things are

| | |
|---|---|
| `src/site/pages.ts` | Every page as a function: a report or some text in, HTML and markdown out |
| `src/site/checks.ts`, `guide.ts`, `docs.ts` | The words |
| `src/site/launch.ts` | The switches |
| `src/site/serve.ts` | The document around a page: titles, share tags, sitemap |
| `src/site/share.ts`, `png.ts` | Share images. Drawn from the saved report, never from the address, and they never start a check |
| `site/js`, `site/css`, `site/fonts` | The browser's side |
| `scripts/build-site.mjs` | Turns `site/` into `public/_site`. wrangler runs it before `dev` and `deploy` |

`npx wrangler dev` runs all of it locally. To see a real grade there, open
`/api.qa`: it checks itself, so it needs no network.

## Later

- **Before and after:** "C to A" when someone fixes their API and runs it again.
  It needs the last grade in the report.
- **A seal for other sites** at `/{domain}/seal.svg`: the live grade and date,
  linking to the report. It says "Graded A", never "certified".
- **A page for site owners** who find the checker in their logs.
