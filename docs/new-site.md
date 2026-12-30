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
- **That page shows the check being made.** While the response is open the Worker
  writes one small `<script>` into it for each request the check makes and one for
  its answer (`listen` in `src/worker.ts`, `reportAsked` in `src/site/serve.ts`).
  `site/js/wait.js` prints them in a window under the name: method, address, what
  was asked for, the status that came back. Nothing is timed or made up, nothing is
  polled, and there is no new address. The check, the JSON and what a script gets
  from `/{domain}` are as they were: only a browser that's navigating (or the home
  page's own script, which sends `x-watch: 1`) is told. That one response is sent
  with `cache-control: no-store, no-transform` so nobody on the way packs the lines
  together and delivers them at the end. When the report arrives it is shown at
  once: the name and the card stay where they are, the window goes, and the
  report's own words come in where it was (`site/js/qa.js`, "a check that was
  running"). Nothing is held back to finish a sequence, and a check quick enough
  that no wait was shown gets the report page as it always was. With reduced
  motion the report simply takes its place. Without a script the window isn't
  shown.
- **Typing a domain goes to that domain's page.** Every form is a real one
  (`action="/"`, `name="domain"`), so without a script the browser asks for
  `/?domain=…` and is sent on to `/{domain}`; `/?run=…` is sent on the same way.
  On the home page the check runs where it was typed (the same window, the same
  lines), and when the report is ready the page moves into `/{domain}`: the card
  travels to its place on the report page. A report that's already saved comes
  back at once, so the page goes straight to it without showing a check that
  isn't being made. Nothing is added to the home page's three reports. The check
  runs once: the report page that opens is the saved one.
- **The home page's own reports open at once.** `/apis.ax`, `/api.qa` and
  `/example.com` are the reports the home page keeps (`sample:{domain}`, no
  expiry), and the menu's Report link goes to one of them. A browser that opens
  one when there's no saved report under five minutes old is sent the kept one
  straight away, under its own date (`x-cache: STALE`, `cache-control: no-store`);
  no check is made to answer it. The page then asks for the new one itself, with
  the home form's request (`x-watch: 1`), says how old the kept one is while it
  does ("19 hours old, checking again" in the line above the name), and puts the
  new report in the old one's place where it stands (`site/js/qa.js`, "a report
  that was kept"). If the new check fails or nothing answers, the kept report
  stays, under its own date. Only a browser's own navigation gets this: a script,
  a crawler, the JSON and the markdown wait for a new check as before. A browser
  with scripts off sees the kept report and its date, and no new check is made
  for it.
- **A check on the home page never leaves the form half under the bar.** Side by
  side (941px and wider) the page stops scrolling where the line with the form
  clears the bar, and on a short screen the window's foot runs past the bottom.
  One above the other with the floating bar (601 to 940px) no position shows the
  card and the window with that line clear, so the bar slides away while the check
  runs (`html.tuck`) and is back when the reader scrolls, reaches for it with the
  keyboard, or comes back to the page. The page's own scroll to the check never
  counts as the reader's: it is over when the page is where it was sent or the
  browser reports `scrollend`, not after a length of time. On a phone the bar is the full width and
  the form sits clear below it (`site/js/qa.js`, `show` and `tuck`).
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
| `site/js`, `site/css`, `site/fonts` | The browser's side. `wait.js` is a script of its own, asked for only by the page a check is running on |
| `scripts/build-site.mjs` | Turns `site/` into `public/_site`. wrangler runs it before `dev` and `deploy` |

`npx wrangler dev` runs all of it locally. To see a real grade there, open
`/api.qa`: it checks itself, so it needs no network.

A check is over too fast locally to watch. `npx wrangler dev --var
SLOW_CHECK_MS:450` holds each of its requests that long, only for a browser that's
waiting on it, so `/api.qa` takes about seven seconds. Leave it unset anywhere
else. Edits under `site/` and `src/site/` rebuild and reload by themselves; after
an edit to `src/worker.ts` alone, restart it.

## Later

- **Before and after:** "C to A" when someone fixes their API and runs it again.
  It needs the last grade in the report.
- **A seal for other sites** at `/{domain}/seal.svg`: the live grade and date,
  linking to the report. It says "Graded A", never "certified".
- **A page for site owners** who find the checker in their logs.
