// One entry per check. `pass` is what the checker really looks for (../checks.ts), said plainly.
// `file` is a small starter that passes. Used by the check pages, the list of checks and the markdown an agent reads.
import { LAUNCH } from './launch.js'

export interface Guide {
  stage: string
  name: string
  why: string[]
  pass: string[]
  miss: string[]
  file: [path: string, text: string] | null
  note?: string
  asks?: string
}
export const STAGES: Record<string, string> = {
  find: 'Find it',
  read: 'Read it',
  call: 'Use it',
  pay: 'Pay for it',
  trust: 'Trust it',
}
export const GUIDE: Record<string, Guide> = {
  'llms-txt': {
    stage: 'find',
    name: 'llms.txt',
    why: [
      'An agent with a job to do decides in seconds whether you can help. On a web page it has to dig through menus, scripts and slogans to find out.',
      '/llms.txt is one short page of plain text. It says what you do and how to start.',
    ],
    pass: [
      'It answers 200 at /llms.txt.',
      'It has a title: a line that starts with #.',
      'It says something: 80 characters or more.',
      'It’s text. A file that starts with < is a web page, and that’s a no.',
    ],
    miss: [
      'The site sends its normal web page for every address, this one included.',
      'There’s a list of links and no title.',
    ],
    file: [
      '/llms.txt',
      '# Your API\n\n> What it does, in one sentence.\n\n## Start here\n\nGET https://your-domain.com/v1/status\nNo key needed.\n\n## The rest\n\n- [Card for agents](/.well-known/agents.json)\n- [Every call](/openapi.json)',
    ],
  },
  'agents-json': {
    stage: 'find',
    name: 'agents.json',
    why: [
      'This is a business card for software. It says who you are and lists the ways in, so an agent doesn’t have to guess addresses.',
      'Most of the other checks start here: the tools you offer, the calls that need no key and what you charge can all be on it.',
    ],
    pass: ['It answers 200 at /.well-known/agents.json.', 'It’s valid JSON.', 'It has a name.'],
    miss: ['It’s at another address, such as /agents.json.', 'A comment or a trailing comma makes the JSON invalid.'],
    file: [
      '/.well-known/agents.json',
      '{\n  "name": "your-domain.com",\n  "description": "What it does, in one sentence.",\n  "interfaces": {\n    "http": {\n      "status": {\n        "method": "GET",\n        "url": "https://your-domain.com/v1/status",\n        "auth": "none"\n      }\n    }\n  },\n  "openapi": "https://your-domain.com/openapi.json"\n}',
    ],
  },
  'icp-json': {
    stage: 'find',
    name: 'icp.json',
    why: [
      'An agent in the wrong place wastes your time and its own.',
      '/icp.json lists who you’re for and what each of them should do first. An agent can tell in one request whether to stay.',
    ],
    pass: ['It answers 200 at /icp.json.', 'It’s valid JSON.', 'It has a list called agent_classes.'],
    miss: ['It describes buyers for a sales team and has no agent_classes.'],
    file: [
      '/icp.json',
      '{\n  "agent_classes": [\n    {\n      "id": "researcher",\n      "fit": "You need company records and have no account.",\n      "flow": "GET /v1/companies?name=… and read the first result."\n    }\n  ],\n  "not_for": ["bulk downloads"]\n}',
    ],
  },
  'content-negotiation': {
    stage: 'read',
    name: 'text first',
    why: [
      'Agents get sent to the same address as people. If a web page comes back, most of what they read is markup.',
      'Send HTML to whoever asks for HTML and text to everyone else. Then one link works for both.',
    ],
    pass: [
      'A plain request to / gets text, and not HTML.',
      'A browser still gets a web page.',
      'A request for JSON gets JSON or text, and never a web page.',
    ],
    miss: [
      'Every request gets the same page.',
      'Only a short list of known AI clients gets text. The checker looks like any other client, so it gets the page.',
    ],
    file: [
      'In your server',
      "app.get('/', (req, res) => {\n  const page = (req.headers.accept || '').includes('text/html')\n  res.set('Vary', 'Accept')\n  if (page) return res.type('html').send(homePage)\n  res.type('text/markdown').send(summary)\n})",
    ],
  },
  openapi: {
    stage: 'read',
    name: 'OpenAPI',
    why: [
      'This lists every call, what to send and what comes back, in a format software already knows.',
      'With it, an agent can write the request itself. Without it, the agent guesses.',
    ],
    pass: [
      'It’s at /openapi.json, or at the address your agents.json gives.',
      'It’s JSON. The checker doesn’t read YAML yet.',
      'It has a version and a list of paths.',
    ],
    miss: ['It’s a YAML file.', 'It’s behind a login, or only inside a docs page.'],
    file: [
      '/openapi.json',
      '{\n  "openapi": "3.1.0",\n  "info": { "title": "Your API", "version": "1.0.0" },\n  "servers": [{ "url": "https://your-domain.com" }],\n  "paths": {\n    "/v1/status": {\n      "get": {\n        "summary": "Is it up?",\n        "security": [],\n        "responses": { "200": { "description": "It’s up" } }\n      }\n    }\n  }\n}',
    ],
  },
  'mcp-declared': {
    stage: 'call',
    name: 'MCP',
    why: [
      'MCP is a common way for an agent to add a tool. If your card names the server and what it can do, an agent can plug you in without reading your docs.',
    ],
    pass: [
      'agents.json has interfaces.mcp.',
      'It says how to connect, with a transport or a url.',
      'It names at least one tool.',
    ],
    miss: ['The server exists and the card doesn’t mention it.', 'The list of tools is empty.'],
    note: 'The checker reads the card. It doesn’t start a server that runs on the agent’s own machine. If yours has a web address, it also looks at how signing in works, and those answers add no points.',
    file: [
      'In /.well-known/agents.json',
      '"interfaces": {\n  "mcp": {\n    "transport": "stdio",\n    "command": "npx your-package mcp",\n    "tools": ["search", "get_record"]\n  }\n}',
    ],
  },
  'keyless-flow': {
    stage: 'call',
    name: 'no account',
    asks: 'Calls you list, with no key',
    why: [
      'A sign-up form needs an inbox, a phone and a person. That’s where most agents stop.',
      'One call that works with no key lets an agent see that you’re real before it asks anyone for anything.',
    ],
    pass: [
      'At least one GET call that you list answers with no key.',
      'Calls that need a key can still say 401. That doesn’t count against you.',
    ],
    miss: [
      'Every call that’s listed asks for a key.',
      'The free call exists, and neither agents.json nor the OpenAPI file lists it.',
    ],
    file: [
      'In /openapi.json',
      '"/v1/companies": {\n  "get": {\n    "summary": "Look up a company. 20 a day with no key.",\n    "security": [],\n    "responses": {\n      "200": { "description": "The first match" }\n    }\n  }\n}',
    ],
  },
  'offers-402': {
    stage: 'pay',
    name: '402 offers',
    asks: 'The test address on your card',
    why: [
      'An agent can’t call sales. When something costs money, the answer has to say what it is, how much it costs and where to pay.',
      'HTTP has had a status for this since the start: 402, Payment Required.',
    ],
    pass: [
      'agents.json lists what you sell under monetization.offers.',
      'If the card gives an address to test, that address answers 402 with type OFFER, an id or a title, and a price or a place to pay.',
      'If everything is free, a pricing file that says so counts as a yes.',
    ],
    miss: ['When the free part runs out, the answer is a bare 401 or 429.', 'The price is “Contact us”.'],
    file: [
      'The answer to a paid call',
      'HTTP/1.1 402 Payment Required\ncontent-type: application/json\n\n{\n  "type": "OFFER",\n  "id": "1000-lookups",\n  "title": "1,000 lookups",\n  "price": { "amount": 10, "currency": "USD", "interval": "one-time" },\n  "checkoutUrl": "https://your-domain.com/pay/1000-lookups"\n}',
    ],
  },
  linkset: {
    stage: 'find',
    name: 'links',
    asks: 'GET / and /llms.txt',
    why: [
      'An agent can arrive at any of your files. If each one points to the others, it finds the rest from wherever it starts.',
    ],
    pass: [
      'llms.txt mentions at least two of agents.json, icp.json, openapi and llms.txt.',
      'Or / sends a Link header.',
    ],
    miss: ['All the files are there and none of them mentions another.'],
    file: [
      'A header on /',
      'Link: </llms.txt>; rel="service-doc",\n      </.well-known/agents.json>; rel="service-desc",\n      </openapi.json>; rel="describedby"',
    ],
  },
  attestation: {
    stage: 'trust',
    name: 'trust ladder',
    why: [
      'There are things you’d only let a known agent do. Write down what a stranger can do and what proof opens more, and an agent knows whether it’s worth trying.',
    ],
    pass: ['agents.json has an attestationLadder.', 'Or icp.json has a ladder.'],
    miss: ['The rules exist, and they’re only in the terms of service.'],
    file: [
      'In /.well-known/agents.json',
      '"attestationLadder": [\n  { "rung": "stranger", "description": "20 lookups a day, no key" },\n  { "rung": "verified", "description": "A confirmed email. 1,000 a day" },\n  { "rung": "paying", "description": "A card on file. No daily limit" }\n]',
    ],
  },
  'claims-honesty': {
    stage: 'truth',
    name: 'claims',
    why: [
      'A dead call is worse than a missing one. An agent believes the list, plans around it and fails halfway through someone’s job.',
    ],
    pass: ['The checker picks some of the calls you list, at random.', 'None of them answers 404 or a server error.'],
    miss: ['An old call is still in the OpenAPI file.', 'The file was written before the call was built.'],
    file: null,
  },
  'schema-conformance': {
    stage: 'truth',
    name: 'answers',
    why: [
      'Agents read answers by shape. If a number comes back as text, or a field is missing, the next step breaks and nobody is there to notice.',
    ],
    pass: [
      'The checker takes the calls it tried that have a published answer format.',
      'Each answer fits that format: the right fields, with the right types.',
    ],
    miss: [
      'A required field is missing when there’s no value for it.',
      'An id is a number in the file and text in the answer.',
    ],
    file: null,
  },
  'contract-diff': {
    stage: 'truth',
    name: 'contract',
    why: [
      'This is the full comparison. It holds every call that’s safe to try against what your OpenAPI file says about it.',
    ],
    pass: [
      'Every GET call that needs no input is there, with the status and the format it promises.',
      'Extra fields and extra calls are fine. Sending more than you promised breaks nothing.',
    ],
    miss: ['The file says JSON and the answer is HTML.', 'A value isn’t in the list of allowed values.'],
    file: null,
  },
}
/** What someone would try, and what stops it. From the threat model in DESIGN.md. */
export const TRICKS: [title: string, text: string][] = [
  ['Edit the tests', 'There are none in your code. The questions come from what you publish.'],
  ['Learn the questions', 'Which calls it tries is random, so you can’t prepare for only a few.'],
  ['Swap the rules for easier ones', 'Your rules have a fingerprint. Change one letter and nothing runs.'],
  ['Show the checker a better side', 'It looks like any other agent, and anyone can send its requests again.'],
  [
    'Change the report',
    LAUNCH.publishedKey
      ? 'It’s signed. Change one letter and the signature breaks.'
      : 'It’s signed, and the real one is always at api.qa for anyone to check.',
  ],
  ['Promise more than you do', 'One false claim caps the grade at a C, however many points you have.'],
]
export const LADDER: [grade: string, points: string, text: string][] = [
  ['A+', '10', 'An agent can do everything here by itself.'],
  ['A', '9', 'It can do nearly everything. One thing is missing.'],
  ['B', '7–8', 'It can do most of it, and works around a gap or two.'],
  ['C', '5–6', 'It gets some of the way. This is also the most you can get with a false claim.'],
  ['D', '3–4', 'It can find you, and then it gets stuck.'],
  ['F', '0–2', 'It can’t use you at all.'],
]
export const ASKED: [question: string, answer: string][] = [
  [
    'Is it really free?',
    'Yes. Anyone can grade any public API with no key and no account. You pay to have a report kept for you, or to be told when a grade changes.',
  ],
  [
    'Can I grade an API that isn’t mine?',
    'Yes. The checker only reads what’s already public, and it only reads. It never signs up, sends data or changes anything.',
  ],
  [
    'Will it slow my API down?',
    'No. A run is a few dozen small requests at most, with a pause between them. After that, everyone who asks about the same domain gets the saved report for a few minutes.',
  ],
  [
    'My API needs a key. Can it still get an A?',
    'Yes. Only one call has to work without a key. The rest can stay closed.',
  ],
  [
    'My API is free. How do I pass the price check?',
    'Say so. Add a pricing file that says "model": "free" and point to it from agents.json. Then there’s nothing to pay for, and the answer is a yes.',
  ],
  [
    'Does an A mean the API is good?',
    'It means an agent can find it, use it and believe what it says. It doesn’t tell you whether the data is right, how fast it is or whether it stays up.',
  ],
  [
    'What if I don’t agree with a grade?',
    'Every request and every answer behind it is in the report. Look at what the checker saw, fix it or show us it’s wrong, and run it again.',
  ],
  [
    'Who grades api.qa?',
    'We do, with the same ten checks and in public. The code is open, so you can run them on us yourself.',
  ],
]
