// How it works, the docs, pricing, the 404, terms and privacy. Each is a list of blocks, shown as a page or as markdown.
// Everything in the docs is what the checker does today: see ../worker.ts, ../alerts.ts and docs/ci.md.
import { LADDER, ASKED } from './guide.js'
import { HONEST } from './checks.js'
import { LAUNCH } from './launch.js'

/** A piece of a page. Each one can be shown as HTML or as markdown. */
export type Block =
  | string
  | { h: string }
  | { code: [title: string, text: string] }
  | { list: string[] }
  | { steps: [string, string][] }
  | { kv: [string, string][] }
  | { lad: 1 }
/** The helpers a page is built with. They live in pages.ts. */
export interface Kit {
  esc(s: unknown): string
  inl(s: string): string
  code(title: string, text: string): string
  form(id: string, label: string): string
  stubs(): string
  faq(q: [string, string][]): string
  sheet(id: string, name: string, fact: string, body: string, dark?: boolean, cls?: string): string
  L(p: string): string
  R(d: string): string
}
export interface Head {
  id: string
  title: string
  h1: string
  lead: string
  crumb?: [text: string, to?: string][]
}
export interface DocPage extends Head {
  kind: 'doc'
  md?: string
  end?: string
  parts: { h: string; b: Block[] }[]
}
export interface OwnPage extends Head {
  kind: 'own'
  html(P: Kit, top: (p: Head, extra?: string) => string): string
  md: string
}
export function block(b: Block, P: Kit): string {
  if (typeof b === 'string') return `<p>${P.inl(b)}</p>`
  if ('h' in b) return `<h3>${P.inl(b.h)}</h3>`
  if ('code' in b) return P.code(b.code[0], b.code[1])
  if ('list' in b) return `<ul class="ls2">${b.list.map((x) => `<li>${P.inl(x)}</li>`).join('')}</ul>`
  if ('steps' in b)
    return `<ol class="steps">${b.steps.map(([t, d], i) => `<li><span class="no">${i + 1}</span><div><h3>${P.inl(t)}</h3><p>${P.inl(d)}</p></div></li>`).join('')}</ol>`
  if ('kv' in b)
    return `<dl class="kv2">${b.kv.map(([t, d]) => `<div><dt class="raw">${P.inl(t)}</dt><dd>${P.inl(d)}</dd></div>`).join('')}</dl>`
  return `<ol class="lad flat">${LADDER.map(([g, n, t]) => `<li data-g="${g}"><div><b>${g}</b><span class="n">${n}</span><span class="t">${P.esc(t)}</span></div></li>`).join('')}</ol>`
}
export const blockMd = (b: Block): string =>
  typeof b === 'string'
    ? b
    : 'h' in b
      ? `### ${b.h}`
      : 'code' in b
        ? `${b.code[0]}\n\n\`\`\`\n${b.code[1]}\n\`\`\``
        : 'list' in b
          ? b.list.map((x) => `- ${x}`).join('\n')
          : 'steps' in b
            ? b.steps.map(([t, d], i) => `${i + 1}. ${t}: ${d}`).join('\n')
            : 'kv' in b
              ? b.kv.map(([t, d]) => `- ${t}: ${d}`).join('\n')
              : LADDER.map(([g, n, t]) => `- ${g} (${n}): ${t}`).join('\n')

const SPEC =
  '{\n  "$type": "PinnedSpec",\n  "name": "must-work",\n  "version": "1",\n  "requirements": [\n    {\n      "id": "openapi",\n      "kind": "surface",\n      "surface": "openapi",\n      "must": "valid"\n    },\n    {\n      "id": "status-answers",\n      "kind": "endpoint",\n      "method": "GET",\n      "path": "/v1/status",\n      "expect": {\n        "status": 200,\n        "contentTypeIncludes": "application/json"\n      }\n    }\n  ]\n}'
const ACTION =
  "name: api.qa\non: deployment_status\njobs:\n  rules:\n    if: github.event.deployment_status.state == 'success'\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n      - run: >\n          npx autonomous-qa verify https://your-domain.com\n          --spec spec.json\n          --expect-digest ${{ vars.API_QA_DIGEST }}"
export const MCP =
  '{\n  "mcpServers": {\n    "api.qa": {\n      "command": "npx",\n      "args": ["-y", "autonomous-qa", "mcp"]\n    }\n  }\n}'
const OFFER =
  'HTTP/1.1 402 Payment Required\n\n{\n  "type": "OFFER",\n  "id": "attested-run",\n  "title": "On-demand attested verification run",\n  "price": {\n    "amount": 5,\n    "currency": "USD",\n    "interval": "one-time"\n  }\n}'

/** What monitoring can tell you about: the alert rules in ../alerts.ts. */
const RULES: [string, string][] = [
  ['gradeRegression', 'The grade is lower than last time.'],
  ['attestationChange', 'Any of the answers changed.'],
  ['uptimeBelowPct', 'It answered less often than this, in percent.'],
  ['latencyAboveMs', 'One answer in twenty took longer than this, in milliseconds.'],
  ['errorRateAbove', 'More answers than this were errors. 0.05 is 5%.'],
]

const DOCS: DocPage = {
  id: 'docs',
  kind: 'doc',
  title: 'api.qa docs',
  h1: 'Everything it can&nbsp;do.',
  md: 'Everything it can do',
  lead: 'There’s one address to remember. The rest is for when you want it in your code, your deploy or your agent.',
  crumb: [['Docs']],
  end: 'Try it on&nbsp;yours.',
  parts: [
    {
      h: 'Grade a domain',
      b: [
        'Put any domain after api.qa. A browser gets a page, and everything else gets markdown.',
        { code: ['Terminal', 'curl https://api.qa/your-domain.com'] },
        'Ask for JSON to get the whole report, with every request and every answer inside.',
        { code: ['Terminal', "curl -H 'accept: application/json' https://api.qa/your-domain.com"] },
        { h: 'What to read in the JSON' },
        {
          kv: [
            ['grade', 'The letter, from A+ to F.'],
            ['axScore.points', 'How many of the ten were a yes.'],
            ['checks[].verdict', '`pass`, `fail` or `skip`, with a sentence in `detail`.'],
            ['gradeNotes', 'Why the grade was capped. Empty if it wasn’t.'],
            ['attested', '`true` when api.qa ran it and signed it.'],
            ['evidence.items', 'Each request and the answer it got.'],
          ],
        },
      ],
    },
    {
      h: 'Let an agent decide',
      b: [
        'Before your agent connects to an API it hasn’t used, have it read two fields and set its own bar.',
        {
          code: [
            'For your agent',
            "Before you use an API you haven’t used before, run:\n\ncurl -H 'accept: application/json' https://api.qa/<its-domain>\n\nGo ahead if attested is true and grade is A or better.\nOtherwise, tell me what’s missing and ask.",
          ],
        },
      ],
    },
    {
      h: 'Add it as a tool',
      b: [
        'api.qa is also an MCP server that runs on your machine. Add this to your agent’s settings.',
        { code: ['MCP settings', MCP] },
        {
          kv: [
            ['verify_domain', 'Grades a domain and returns the report.'],
            ['discover_domain', 'Lists what a domain publishes for agents, with no grade.'],
            ['verify_pinned_spec', 'Checks a domain against rules of your own.'],
          ],
        },
        'A run on your own machine is for you. It’s never signed, so nobody else should rely on it.',
      ],
    },
    {
      h: 'Check your own rules',
      b: [
        'The ten checks are the same for everyone. For what your API has to do, write your own.',
        { code: ['spec.json', SPEC] },
        'Get its fingerprint once and keep it somewhere the agent that writes your code can’t change.',
        { code: ['Terminal', 'npx autonomous-qa spec-digest spec.json'] },
        'Then check against it. If the file has changed by one letter, nothing runs.',
        {
          code: [
            'Terminal',
            'npx autonomous-qa verify https://your-domain.com \\\n  --spec spec.json \\\n  --expect-digest <fingerprint>',
          ],
        },
        'To have api.qa run it instead of your own machine, send the same thing. You’re done when the answer says `"passed": true`.',
        {
          code: [
            'POST https://api.qa/verify',
            '{\n  "target": "https://your-domain.com",\n  "specText": "<the text of spec.json>",\n  "expectedDigest": "<fingerprint>"\n}',
          ],
        },
      ],
    },
    {
      h: 'Stop a bad deploy',
      b: [
        '`verify` ends with an error if any rule fails, the fingerprint is wrong or your API can’t be reached. That’s enough to stop a pipeline.',
        { code: ['.github/workflows/api-qa.yml', ACTION] },
        'Don’t use the plain grade command for this. It only ends with an error on an F, so a drop from A to D would go through.',
      ],
    },
    LAUNCH.monitors
      ? {
          h: 'Monitor it',
          b: [
            'Register a domain and how often to check it, in seconds. Add what you want to hear about and where to send it.',
            {
              code: [
                'POST https://api.qa/monitors',
                '{\n  "target": "https://your-domain.com",\n  "interval": 3600,\n  "alerts": {\n    "gradeRegression": true,\n    "channels": [\n      { "type": "webhook", "url": "https://your-domain.com/hooks/api-qa" }\n    ]\n  }\n}',
              ],
            },
            { kv: RULES },
            'Send alerts to `webhook`, `slack`, `pagerduty` or `agent-callback`. To see every run so far, ask for `/monitors/<id>`. For uptime and speed over time, ask for `/monitors/<id>/series`.',
          ],
        }
      : {
          h: 'Monitor it',
          b: [
            'Tell us the domain, how often to check it and where to send alerts, and we’ll set it up. Email [team@do.industries](mailto:team@do.industries). You can ask to hear about any of these:',
            { kv: RULES },
            'Alerts can go to a webhook, Slack, PagerDuty or an agent of yours.',
          ],
        },
    {
      h: 'Pay for a report',
      b: [
        'Paid calls answer with 402 and an offer, so an agent knows the price before it agrees to anything.',
        { code: ['GET https://api.qa/offers/attested-run', OFFER] },
        'The free grade never answers 401 or 402. See [pricing](pricing).',
      ],
    },
    {
      h: 'Check a signature',
      b: [
        'The fingerprint is the SHA-256 of the report as JSON with its keys in order, and with `attestation` and `attested` left out. The signature is Ed25519 over that fingerprint.',
        ...(LAUNCH.rejudge
          ? [
              'Run the checks again over the saved answers and you should get the same grade. If you don’t, either the report was changed or it came from another version of the checker.',
              {
                code: [
                  'Terminal',
                  "curl -H 'accept: application/json' https://api.qa/your-domain.com \\\n  | npx autonomous-qa rejudge",
                ],
              } as Block,
            ]
          : ['If someone hands you a report, compare it with the one at api.qa. That one always comes from us.']),
      ],
    },
    {
      h: 'Limits and errors',
      b: [
        {
          kv: [
            ['Saved reports', 'For about five minutes, everyone who asks about a domain gets the same report.'],
            ['429', 'Someone just graded this one and there’s no saved report. Wait for `retryAfterMs`.'],
            ['400', 'It isn’t a public domain, or the fingerprint doesn’t match the rules.'],
            ['402', 'This one costs money. The offer is in the answer.'],
            ['404', 'There’s nothing at that address.'],
          ],
        },
        'It never opens private addresses, and it reads at most 256 KB of any answer.',
      ],
    },
  ],
}
const HOW: DocPage = {
  id: 'how',
  kind: 'doc',
  title: 'How api.qa works',
  h1: 'The same questions, asked from&nbsp;outside.',
  md: 'The same questions, asked from outside',
  lead: 'api.qa meets your API the way a new agent would. It knows the domain and nothing else.',
  crumb: [['How it works']],
  end: 'See it&nbsp;work.',
  parts: [
    {
      h: 'A run, start to finish',
      b: [
        {
          steps: [
            [
              'It reads what you publish',
              'It asks for / as an agent, as a browser and as JSON. Then for llms.txt, agents.json, icp.json and your OpenAPI file.',
            ],
            [
              'It tries some of your calls',
              'It picks from the calls you say need no key. The pick is random, and the number it started from is in the report.',
            ],
            [
              'It judges what came back',
              'The same answers always get the same grade. No person or AI model has a say in it.',
            ],
            [
              'It signs the report',
              'The report holds every request and every answer. The key that signs it isn’t in any code.',
            ],
          ],
        },
      ],
    },
    {
      h: 'From points to a letter',
      b: [
        'Each of the ten [checks](checks) is a yes or a no. A yes is one point, and they all count the same.',
        { lad: 1 },
      ],
    },
    {
      h: 'What caps it',
      b: [
        'Three more questions add no points. They compare what you say with what you do, and a single no caps the grade at a C.',
        { list: HONEST.map((c) => c.q) },
        'That’s on purpose. An agent can work around something that’s missing. It can’t work around something it was told that isn’t true.',
      ],
    },
    {
      h: 'What decides the result',
      b: [
        'Five things, and all of them are in the report. Change any one and its fingerprint changes too.',
        {
          kv: [
            ['What you publish', 'Your files, as they were at that moment.'],
            ['What your API answers', 'The real answers to real requests.'],
            ['The rules', 'The ten checks, or your own rules held by their fingerprint.'],
            ['The random number', 'Which calls it picked. Use it again and you get the same pick.'],
            ['The version', 'Which version of the checker ran.'],
          ],
        },
      ],
    },
    {
      h: 'How it treats your API',
      b: [
        {
          list: [
            'It only reads. It never signs up, sends data or changes anything.',
            'It pauses between requests, and a run is a few dozen at most.',
            'It reads at most 256 KB of any answer and gives up after 10 seconds.',
            'It doesn’t try to get past a login, guess keys or test how much traffic you can take.',
            'It won’t open private addresses, so nobody can point it at a network they shouldn’t see.',
          ],
        },
        'The one exception is [your own rules](docs). Those can send data, because you wrote them for your own API.',
      ],
    },
    {
      h: 'What it can’t tell you',
      b: [
        'A grade says that an agent can find your API, use it and believe what it says. It doesn’t say any of this:',
        {
          list: [
            'Whether your data is right.',
            'How fast you are, or whether you’ll stay up. [Monitoring](docs#monitor-it) covers that.',
            'Whether an MCP server that runs on the agent’s own machine really works. It checks that the card names it and its tools.',
            'Whether you’ll be the same tomorrow. A report is about one moment, and it’s dated.',
          ],
        },
      ],
    },
  ],
}
const LEGAL: DocPage = {
  id: 'legal',
  kind: 'doc',
  title: 'api.qa terms and privacy',
  h1: 'Terms and&nbsp;privacy',
  md: 'Terms and privacy',
  lead: 'Last updated December 28, 2026.',
  crumb: [['Terms and privacy']],
  parts: [
    {
      h: 'Terms',
      b: [
        'These terms are between you and Do Industries, Inc. (“we”). They cover the site, the checker, the command line tool and the MCP server. If you use them, you agree to these terms. You must be at least 13.',
        { h: 'Your agent acts for you' },
        'When software you run uses api.qa, it acts for you. You’re responsible for what it does and for what it spends.',
        { h: 'What a grade means' },
        'A grade says how an API answered our checks at one moment. It isn’t advice or a guarantee. It doesn’t promise that an API is safe, that its data is right or that it will stay up.',
        { h: 'Grading other people’s APIs' },
        'You can grade any public API. Reports are public, and we can show them. If you own an API and think a report about it is wrong, email [team@do.industries](mailto:team@do.industries).',
        { h: 'Paying' },
        'We state the price before we charge. When you or your agent accept it, you agree to pay it. Our payment provider handles the payment. If a charge looks wrong, email us and we’ll look into it.',
        { h: 'Fair use' },
        'Don’t use api.qa to break the law, harm anyone or get in the way of our systems or anyone else’s. Don’t try to get around a limit. Don’t change a report and pass it off as ours.',
        { h: 'What we don’t promise' },
        'api.qa is provided “as is”, without warranties of any kind. We don’t promise that it will always work or be free of errors. To the extent the law allows, we aren’t liable for indirect or consequential losses. Our total liability is limited to what you paid us in the past 12 months or $100, whichever is greater.',
        { h: 'Ending it' },
        'You can stop using api.qa at any time. We can suspend access for anyone who breaks these terms.',
        { h: 'The rest' },
        'Delaware law applies to these terms, and disputes go to arbitration. We may update these terms. If you keep using api.qa after that, you accept the changes.',
      ],
    },
    {
      h: 'Privacy',
      b: [
        { h: 'What we collect' },
        {
          list: [
            'When you or your agent visit: the address of the request, the device or client making it, and what was asked for.',
            'When a domain is graded: what the domain answered. That goes in the report, and reports are public.',
            'If you watch a domain: where to send alerts.',
            'If you pay: what you bought and when. Our payment provider handles your card, and we don’t store the number.',
            'If you email us: what you send.',
          ],
        },
        { h: 'What we use it for' },
        'To run api.qa and make it better, to process payments, to tell you about important changes, and to stop fraud and abuse.',
        { h: 'Who sees it' },
        'We don’t sell your data. We share it with the companies that help us run the service, such as hosting and payments. We also share data when the law requires it, or when you ask us to.',
        { h: 'Your choices' },
        'Email [team@do.industries](mailto:team@do.industries) to see, correct or delete what we hold about you.',
        { h: 'Keeping it safe' },
        'We take reasonable steps to protect your data. No system is perfectly secure.',
        { h: 'Changes' },
        'If this policy changes, we’ll post the new one here with a new date.',
      ],
    },
  ],
}
const ROWS: [what: string, ...plans: (string | 0 | 1)[]][] = [
  ['The grade and all ten answers', 1, 1, 1],
  ['What to fix, and how', 1, 1, 1],
  ['Signed, with the evidence inside', 1, 1, 1],
  ['How fresh it is', 'Up to 5 minutes old', 'Run when you ask', 'Run on your schedule'],
  ['Its own address, which never changes', 0, 1, 0],
  ['Checks again by itself', 0, 0, 1],
  ['Alerts when something changes', 0, 0, 1],
  ['Uptime, speed and errors', 0, 0, 1],
  ['A timeline of your grades', 0, 0, 1],
  ['Account needed', 'No', 'No', 'No'],
]
const COLS = ['Public grade', 'Permanent report', 'Monitoring'],
  PRICE = ['$0', '$5 / report', '$20 / month']
const cellv = (v: string | 0 | 1) => (v === 1 ? 'Yes' : v === 0 ? '–' : v)
const PRICING: OwnPage = {
  id: 'pricing',
  kind: 'own',
  title: 'api.qa pricing',
  h1: 'Grading is&nbsp;free.',
  lead: 'No key and no account. You only pay to keep a report for good, or to have your API watched.',
  crumb: [['Pricing']],
  html: (
    P,
    top,
  ) => `${top(PRICING)}<section class="lt"><div class="wrap"><p class="rule"><span>Three ways</span><span>No account</span></p>${P.stubs()}
  <p class="rule r2"><span>Side by side</span><span>What you get</span></p><div class="seg cmpt" role="radiogroup" aria-label="Which plan" id="cmp-t">${PRICE.map((p, i) => `<button type="button" role="radio" aria-checked="${!i}" tabindex="${i ? -1 : 0}" aria-label="${COLS[i]}"><span>${p.split(' ')[0]}</span></button>`).join('')}</div><div class="cmp" id="cmp" data-on="0" role="table" aria-label="What each one includes"><div class="cr ch" role="row"><span role="columnheader"></span>${COLS.map((c, i) => `<span role="columnheader" data-c="${i}"><b>${c}</b><em>${PRICE[i]}</em></span>`).join('')}</div>${ROWS.map(([t, ...v]) => `<div class="cr" role="row"><span role="rowheader">${t}</span>${v.map((x, i) => `<span role="cell" data-c="${i}"${x === 0 ? ' class="nil"' : ''}>${cellv(x)}</span>`).join('')}</div>`).join('')}</div></div></section>
  ${P.sheet('', 'Paying', 'By people and agents', `<div class="split"><div>${LAUNCH.checkout ? '<h2>Your agent can pay for&nbsp;it.</h2><p>Ask for a paid report and api.qa answers with 402 and an offer. The price is in the answer, so an agent can check it against its budget, or pass the link to you.</p><p>Nothing is charged until someone accepts, and it never costs more than the price it shows.</p>' : '<h2>Your agent can see the&nbsp;price.</h2><p>Ask for a paid report and api.qa answers with 402 and an offer. The price is in the answer, so an agent can check it against its budget before it asks you.</p><p>To go ahead, email us. It never costs more than the price it shows.</p>'}</div>${P.code('GET https://api.qa/offers/attested-run', OFFER)}</div>`, true)}
  <section class="lt"><div class="wrap"><p class="rule"><span>Questions</span><span>About paying</span></p><div class="qa"><h2>Before you&nbsp;pay.</h2><div class="faqh">${P.faq(MONEY)}</div></div></div></section>`,
  get md() {
    return `# Grading is free\n\n> ${this.lead}\n\n${COLS.map(
      (c, i) =>
        `## ${c}: ${PRICE[i]}\n\n${ROWS.filter((r) => r[i + 1] !== 0)
          .map((r) => `- ${r[0]}${r[i + 1] === 1 ? '' : ': ' + r[i + 1]}`)
          .join('\n')}`,
    ).join(
      '\n\n',
    )}\n\n## Paying\n\nAsk for a paid report and api.qa answers with 402 and an offer. The price is in the answer.\n\n\`\`\`\n${OFFER}\n\`\`\`\n\n${MONEY.map(([q, a]) => `## ${q}\n\n${a}`).join('\n\n')}\n`
  },
}
const MONEY: [string, string][] = [
  ASKED[0]!,
  [
    'What’s different about the $5 report?',
    'It’s run right when you ask for it, and kept at its own address, which never changes. Use it when someone else has to be able to check it later, such as in a contract or a handover.',
  ],
  [
    'Do I pay to grade my own API over and over?',
    'No. Grade it as often as you need while you build. The free grade is the same grade.',
  ],
  ['Can I stop the monthly one?', 'Yes, whenever you like. Email [team@do.industries](mailto:team@do.industries).'],
]
/** The list of checks. pages.ts builds it, because it's made of the checks themselves. */
export const CHECKS_PAGE: Head & { more: [string, string][] } = {
  id: 'checks',
  title: 'The api.qa checks',
  h1: 'What it asks, and how to&nbsp;pass.',
  lead: 'Ten questions for points and three for the truth. Each one has its own page, with what the checker looks for and something to start from.',
  crumb: [['Checks']],
  more: [
    ['Signing in over MCP', 'If your MCP server has a web address: can an agent find out how to sign in?'],
    ['Agent sign-in', 'If agents can register themselves: can they be approved, and cut off again?'],
    ['The MCP registry', 'If you publish a server.json: is it valid, does it answer and is it yours?'],
    ['Screens inside a chat', 'If your tools show a screen: does it stand on its own and keep secrets out?'],
    ['Answers that stream', 'If answers arrive in pieces: is every piece in the right format?'],
    ['GS1 Digital Link', 'If you answer for product barcodes: is your resolver file valid?'],
    ['Your own tests', 'If you publish a test suite: do you pass it, and does it cover what you promise?'],
    ['The full protocol', 'If you follow the protocol: does each kind of visitor get the format it asked for?'],
  ],
}
export const LOST: OwnPage = {
  id: 'lost',
  kind: 'own',
  title: 'Nothing here. api.qa',
  h1: 'There’s nothing&nbsp;here.',
  lead: 'Check the address, or grade a domain instead. That’s what the bit after the slash is for.',
  crumb: [['404']],
  html: (P, top) =>
    top(LOST, `<div class="lostf">${P.form('dom4', 'An API’s domain')}</div>`) +
    `<section class="lt"><div class="wrap"><p class="rule"><span>Try one of these</span><span>404</span></p><nav class="pn three3" aria-label="Other pages"><a href="${P.R('apis.ax')}"><span>A real report</span><b class="q">apis.ax</b></a><a href="${P.L('checks')}"><span>The checks</span><b class="q">What it asks, and how to pass</b></a><a href="${P.L('docs')}"><span>Docs</span><b class="q">Everything it can do</b></a></nav></div></section>`,
  md: '# There’s nothing here\n\n> Check the address, or grade a domain: `curl https://api.qa/your-domain.com`\n\n- [The checks](https://api.qa/checks)\n- [Docs](https://api.qa/docs)\n',
}
export const PAGES: Record<string, DocPage | OwnPage> = { how: HOW, docs: DOCS, pricing: PRICING, legal: LEGAL }
