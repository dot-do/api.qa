// What each check means, in plain words. Used by the home page, the report page and the prompt for a coding agent.
// `fix` has to stay true to what the checker looks for in ../checks.ts.
import type { AxScore, CheckResult, DiscoveryReport, Verdict, VerificationReport } from '../types.js'

/** A question about an API, and how to say each answer. */
export interface Question {
  id: string
  q: string
  yes: string
  no: string
  fix: string
}
export interface ScoredQuestion extends Question {
  sb: string
  path: string
  can: string
  ask: string
  ex: string[]
}
/** A question to fix. `own` means it's in the checker's words, because we have none for it yet. */
export interface ToFix {
  id: string
  q: string
  no: string
  fix: string
  own?: boolean
}
/** The checker's report. Its type is the contract: rename a field in ../types.ts and these pages stop compiling. */
export type Report = Omit<VerificationReport, 'axScore' | 'grade'> & {
  grade: string
  axScore: Omit<AxScore, 'max'> & { max?: number }
}
export type WholeReport = Report & { axScore: { max: number } }
const WHOLE = new WeakSet<object>()
// `ask` and `ex` are api.qa's own answers to its own questions, shortened with … where they run long.
export const CHECKS: ScoredQuestion[] = [
  {
    id: 'llms-txt',
    q: 'Does it say what it does?',
    sb: 'A plain summary at /llms.txt, written for machines.',
    path: '/llms.txt',
    can: 'find out what it does',
    yes: 'There’s a readable summary at /llms.txt.',
    no: 'There’s no summary an agent can read at /llms.txt.',
    fix: 'Put a short markdown summary at /llms.txt: a title, what it does, and one call to try.',
    ask: 'GET /llms.txt',
    ex: [
      '200 text/markdown',
      '# api.qa',
      '',
      '> AX = Agent eXperience — what',
      '> UX and DX were for humans,',
      '> AX is for agents.',
      '…',
    ],
  },
  {
    id: 'agents-json',
    q: 'Does it have a card for agents?',
    sb: '/.well-known/agents.json, with a name and a way in.',
    path: '/.well-known/agents.json',
    can: 'find its card',
    yes: 'The card is there, with a name and a way in.',
    no: 'There’s no card at /.well-known/agents.json.',
    fix: 'Publish /.well-known/agents.json with a name and your interfaces.',
    ask: 'GET /.well-known/agents.json',
    ex: [
      '200 application/json',
      '{',
      '  "name": "api.qa",',
      '  "url": "https://api.qa",',
      '  "interfaces": {',
      '    "http": { … },',
      '    "cli": { … },',
      '    "mcp": { … }',
      '  }',
      '}',
    ],
  },
  {
    id: 'icp-json',
    q: 'Does it say who it’s for?',
    sb: '/icp.json, so an agent knows if it’s in the right place.',
    path: '/icp.json',
    can: 'tell who it’s for',
    yes: 'An agent can tell whether it’s in the right place.',
    no: 'Nothing at /icp.json says who it’s for.',
    fix: 'Publish /icp.json with agent_classes: who it’s for, and the first call for each.',
    ask: 'GET /icp.json',
    ex: [
      '200 application/json',
      '{',
      '  "agent_classes": [{',
      '    "id": "builder",',
      '    "fit": "You just built or changed',
      '      an API and need to know',
      '      it works."',
      '  }, …]',
      '}',
    ],
  },
  {
    id: 'content-negotiation',
    q: 'Does it answer in text?',
    sb: 'The same address gives curl text and a browser a page.',
    path: '/',
    can: 'read it as text',
    yes: 'Agents get text, and people get a page.',
    no: 'An agent that asks for text gets a web page.',
    fix: 'Send markdown or JSON from / when a request doesn’t ask for HTML.',
    ask: 'GET /\nAccept: */*',
    ex: [
      '200 text/markdown',
      '# api.qa',
      '',
      '> AX = Agent eXperience — what',
      '> UX and DX were for humans,',
      '> AX is for agents.',
      '…',
    ],
  },
  {
    id: 'openapi',
    q: 'Does it list every call?',
    sb: 'An OpenAPI file, found and readable.',
    path: '/openapi.json',
    can: 'work out how to call it',
    yes: 'The OpenAPI file is there, and it reads.',
    no: 'There’s no OpenAPI file it can read.',
    fix: 'Publish an OpenAPI 3.1 file at /openapi.json, or link it from agents.json.',
    ask: 'GET /openapi.json',
    ex: [
      '200 application/json',
      '{',
      '  "openapi": "3.1.0",',
      '  "info": { "title": "api.qa", … },',
      '  "paths": {',
      '    "/health": { … }, …',
      '  }',
      '}',
    ],
  },
  {
    id: 'mcp-declared',
    q: 'Does it plug in as a tool?',
    sb: 'An MCP server on the card, with its tools named.',
    path: '/.well-known/agents.json',
    can: 'plug it in as a tool',
    yes: 'There’s an MCP server, and its tools are named.',
    no: 'The card doesn’t name an MCP server and its tools.',
    fix: 'Add interfaces.mcp to agents.json, with a transport and a list of tools.',
    ask: 'GET /.well-known/agents.json',
    ex: [
      '200 application/json',
      '"mcp": {',
      '  "transport": "stdio",',
      '  "command": "npx autonomous-qa mcp",',
      '  "tools": [',
      '    "verify_domain",',
      '    "discover_domain",',
      '    "verify_pinned_spec"',
      '  ]',
      '}',
    ],
  },
  {
    id: 'keyless-flow',
    q: 'Does it work with no account?',
    sb: 'At least one call gives a real answer with no key.',
    path: '',
    can: 'try it with no account',
    yes: 'A stranger gets a real answer.',
    no: 'Nothing answers without an account.',
    fix: 'Let one GET call work with no key, and list it in agents.json or your OpenAPI file.',
    ask: 'GET /health\n(no key)',
    ex: ['200 application/json', '{', '  "ok": true,', '  "verifier": "api.qa",', '  "version": "0.4.4"', '}'],
  },
  {
    id: 'offers-402',
    q: 'Does it show a price?',
    sb: 'A paid call answers 402 with an id, a title and a price.',
    path: '',
    can: 'see a price',
    yes: 'The price is there before the bill.',
    no: 'It can’t find out what anything costs.',
    fix: 'Declare an offer in agents.json, and answer a paid call with a 402 that carries an id, a title and a price.',
    ask: 'GET /offers/attested-run',
    ex: [
      '402 application/json',
      '{',
      '  "type": "OFFER",',
      '  "id": "attested-run",',
      '  "price": {',
      '    "amount": 5,',
      '    "currency": "USD",',
      '    "interval": "one-time"',
      '  }, …',
      '}',
    ],
  },
  {
    id: 'linkset',
    q: 'Do its files link to each other?',
    sb: 'From any one of them, an agent can find the rest.',
    path: '/llms.txt',
    can: 'get from one file to the next',
    yes: 'One file leads to the next.',
    no: 'Each file is an island. None of them points to the others.',
    fix: 'Link the other files from llms.txt, or send them in a Link header from /.',
    ask: 'GET /',
    ex: [
      '200 text/markdown',
      'Link:',
      '  </llms.txt>;',
      '    rel="service-doc",',
      '  </.well-known/agents.json>;',
      '    rel="service-desc",',
      '  </openapi.json>;',
      '    rel="describedby"',
    ],
  },
  {
    id: 'attestation',
    q: 'Does it say how to earn trust?',
    sb: 'The steps from stranger to trusted, written down.',
    path: '/icp.json',
    can: 'see how to earn its trust',
    yes: 'It says what a stranger can do, and what opens more.',
    no: 'It doesn’t say what proof opens what.',
    fix: 'Add an attestationLadder to agents.json: what a stranger can do, and what proof opens more.',
    ask: 'GET /.well-known/agents.json',
    ex: [
      '200 application/json',
      '"attestationLadder": [',
      '  { "rung": "advisory-local" },',
      '  { "rung": "attested-remote" },',
      '  …',
      ']',
    ],
  },
]
/** These add no points. A no caps the grade at C. */
export const HONEST: Question[] = [
  {
    id: 'claims-honesty',
    q: 'Do the calls it lists exist?',
    yes: 'Every call it was asked about is really there.',
    no: 'It lists a call that isn’t there.',
    fix: 'Take the dead call out of your files, or bring it back.',
  },
  {
    id: 'schema-conformance',
    q: 'Do the answers match what it published?',
    yes: 'The answers have the shape it promised.',
    no: 'An answer has a different shape from the one it published.',
    fix: 'Make the answer match its schema, or correct the schema.',
  },
  {
    id: 'contract-diff',
    q: 'Does it behave the way its contract says?',
    yes: 'It does what its OpenAPI file says it does.',
    no: 'It does something its OpenAPI file doesn’t say.',
    fix: 'Bring the OpenAPI file and the API back into line.',
  },
]
/** Everything else the checker can look at. Most APIs don't use most of it. */
export const MORE: [name: string, ids: RegExp, why: string][] = [
  ['Signing in over MCP', /^mcp-(oauth|pkce|www)/, 'For an MCP server with a web address.'],
  ['Agent sign-in', /^(aap|authmd)/, 'For agents that register themselves.'],
  ['The MCP registry', /^mcp-(server-json|remote-live|registry)/, 'For servers listed in the registry.'],
  ['Screens inside a chat', /^mcp-ui/, 'For tools that show a screen.'],
  ['Answers that stream', /^ui-stream/, 'For answers that arrive in pieces.'],
  ['GS1 Digital Link', /^digital-link/, 'For product barcodes.'],
  ['Its own tests', /^(published-test|capability-cov)/, 'For APIs that publish a test suite.'],
  [
    'The full protocol',
    /^(machine-legible|conneg|card-interfaces|probe-manifest)/,
    'For APIs that follow the full protocol.',
  ],
]
export const GRADES: [points: number, grade: string][] = [
  [10, 'A+'],
  [9, 'A'],
  [7, 'B'],
  [5, 'C'],
  [3, 'D'],
  [0, 'F'],
]
export const gradeFor = (n: number): string => (GRADES.find((g) => n >= g[0]) ?? GRADES[GRADES.length - 1]!)[1]
const list = (a: string[]): string =>
  a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1]!
/** A report with every field the pages lean on. The checker can leave these out, or add checks, and the pages still stand. */
export function whole(r: Report): WholeReport {
  if (WHOLE.has(r)) return r as WholeReport
  const items = r.axScore.items ?? [],
    checks = r.checks ?? [],
    has = new Set(checks.map((c) => c.id))
  const out: WholeReport = {
    ...r,
    gradeNotes: r.gradeNotes ?? [],
    discovery: r.discovery ?? ({ evidenceDigest: '' } as DiscoveryReport),
    evidence: { ...r.evidence, items: r.evidence?.items ?? [] },
    checks: [
      ...checks,
      ...items
        .filter((i) => !has.has(i.id))
        .map((i) => ({ id: i.id, title: i.title, verdict: i.verdict as Verdict, detail: '', evidence: [] })),
    ],
    axScore: {
      ...r.axScore,
      items,
      max: r.axScore.max || items.length,
      points: r.axScore.points ?? items.filter((i) => i.verdict === 'pass').length,
    },
  }
  WHOLE.add(out)
  return out
}
/** Nothing answered at all, so the grade says nothing about the API. */
export const silent = (r: Report): boolean => {
  const E = r.evidence?.items ?? []
  return E.length > 0 && E.every((e) => e.status === null)
}
/** The whole report in one or two sentences. */
export function sentence(r0: Report): string {
  const r = whole(r0)
  if (silent(r)) return `Nothing answered at ${host(r)}. Check the spelling, or that it’s up.`
  const no = r.axScore.items
      .filter((i) => i.verdict !== 'pass')
      .flatMap((i) => CHECKS.find((c) => c.id === i.id) ?? []),
    lies = r.gradeNotes.length > 0,
    n = r.axScore.points
  if (lies) return `It scores ${n} out of ${r.axScore.max}, but it says something that isn’t true. That caps it at a C.`
  if (!no.length && n < r.axScore.max) return `It scores ${n} out of ${r.axScore.max}. The report shows what’s missing.`
  if (!no.length) return 'An agent can do everything here by itself, from finding it to paying for it.'
  // what matters most to an agent that has a job to do comes first
  const rank = [
      'openapi',
      'keyless-flow',
      'offers-402',
      'content-negotiation',
      'llms-txt',
      'agents-json',
      'mcp-declared',
      'linkset',
      'icp-json',
      'attestation',
    ],
    worst = no
      .sort((a, b) => rank.indexOf(a.id) - rank.indexOf(b.id))
      .slice(0, 3)
      .map((c) => c.can)
  return n >= 9
    ? `An agent can do nearly everything here by itself. It can’t ${list(worst)}.`
    : n >= 5
      ? `An agent gets some of the way. It can’t ${list(worst)}.`
      : `An agent gets stuck here. It can’t ${list(worst)}.`
}
/** What to fix. A check we have no words for yet uses the checker's own. */
export const failing = (r0: Report): ToFix[] => {
  const r = whole(r0),
    at = (id: string): Partial<CheckResult> => r.checks.find((k) => k.id === id) ?? {},
    ours: Question[] = [...CHECKS, ...HONEST],
    ids = new Set(ours.map((c) => c.id))
  return [
    ...ours.filter((c) => at(c.id).verdict === 'fail'),
    ...r.axScore.items
      .filter((i) => i.verdict === 'fail' && !ids.has(i.id))
      .map((i) => ({ id: i.id, q: i.title, no: '', fix: at(i.id).detail || i.title, own: true })),
  ]
}
/** What to paste into a coding agent. */
export const prompt = (r: Report): string =>
  `An agent tried to use ${host(r)} with no account and couldn’t do all of it. Fix these:\n\n${failing(r)
    .map((c) => `- ${c.fix}\n  The checker said: ${r.checks.find((k) => k.id === c.id)?.detail || 'no'}`)
    .join(
      '\n',
    )}\n\nDon’t change how the product works for people. Don’t publish anything that isn’t true: a claim the API doesn’t keep caps the grade at C.\n\nWhen you’re done, check it with: curl https://api.qa/${host(r)}\nThe rules in full: https://apis.ax/axp`
export const host = (r: Report): string => r.target.replace(/^https?:\/\//, '')
