/**
 * The site: every address answers a person and an agent, a report from a
 * stranger's API can't break the page, nothing on it promises what the service
 * doesn't do yet (src/site/launch.ts), and asking for a picture never starts a
 * check.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { MemoryKV, ReportCache } from '../src/cache.js'
import { MemoryCooldown } from '../src/cooldown.js'
import type { Fetcher } from '../src/http.js'
import type { VerificationReport } from '../src/types.js'
import { reportMarkdown } from '../src/render.js'
import { CHECKS } from '../src/site/checks.js'
import * as site from '../src/site/serve.js'
import { homeImage } from '../src/site/share.js'
import { createApp, type App } from '../src/worker.js'
import { goodTargetRoutes, makeFetcher } from './helpers.js'

const root = resolve(__dirname, '..')
const HTML = 'text/html,application/xhtml+xml'
const PAGES = ['/', '/checks', '/how', '/docs', '/pricing', '/legal']
const good = makeFetcher(goodTargetRoutes())
const app = (opts: Parameters<typeof createApp>[1] = {}): App =>
  createApp({}, { externalFetcher: good, externalDelayMs: 0, ...opts })
const get = (a: App, path: string, headers: Record<string, string> = { accept: HTML }): Promise<Response> =>
  a.fetch(new Request(`https://api.qa${path}`, { headers }))
const text = async (a: App, path: string, accept = HTML): Promise<string> => (await get(a, path, { accept })).text()
/** What a person can read: no scripts, styles or tags. */
const words = (html: string): string =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

describe('the pages', () => {
  it('each has one heading, a title of its own, a share image and its real address', async () => {
    const a = app()
    const all = [...PAGES, ...[...site.sitemap().matchAll(/<loc>https:\/\/api\.qa(\/[^<]*)</g)].map((m) => m[1]!)]
    const titles = new Map<string, string>()
    for (const path of new Set(all)) {
      const res = await get(a, path)
      const html = await res.text()
      expect(res.status, path).toBe(200)
      expect(html.match(/<h1/g), path).toHaveLength(1)
      expect(html, path).toContain(`<link rel="canonical" href="https://api.qa${path}">`)
      expect(html, path).toContain('<meta property="og:image" content="https://api.qa/og/home.png">')
      expect(html, path).not.toMatch(/undefined|\[object |\$\{(?!\{)|NaN/)
      titles.set(/<title>([^<]+)/.exec(html)![1]!, path)
    }
    expect(titles.size).toBe(new Set(all).size)
  })

  it('the logo is one drawing: in the header, the footer, the browser tab and share images', async () => {
    const a = app()
    const shape = /class="sh" fill-rule="evenodd" d="([^"]+)"/.exec(await text(a, '/favicon.svg', '*/*'))![1]!
    expect((await text(a, '/')).split(shape)).toHaveLength(3)
    expect(homeImage()).toContain(shape)
    for (const path of ['/favicon.ico', '/apple-touch-icon.png'])
      expect((await get(a, path)).headers.get('content-type')).toBe('image/png')
  })

  it('an agent gets the same address as markdown', async () => {
    const a = app()
    for (const path of ['/checks', '/checks/llms-txt', '/how', '/docs', '/pricing', '/legal']) {
      const res = await get(a, path, { accept: '*/*' })
      expect(res.headers.get('content-type')).toContain('text/markdown')
      expect(await res.text(), path).toMatch(/^# \S/)
    }
    expect((await get(a, '/docs')).headers.get('vary')).toBe('accept')
  })

  it('every link inside the site goes somewhere, and so does every part of a page it points to', async () => {
    const a = app()
    const links = new Set<string>()
    for (const path of [...PAGES, '/checks/llms-txt', '/checks/claims', '/good.example', '/nope'])
      for (const m of (await text(a, path)).matchAll(/href="(\/[^"]*)"/g)) links.add(m[1]!.replace(/&amp;/g, '&'))
    for (const link of links) {
      if (link.startsWith('/_site/')) continue
      const [path, part] = link.split('#')
      // A report on another API is a check, not a page of ours.
      if (/^\/[^/]+\.(ax|com)$/.test(path!)) continue
      const res = await get(a, path || '/')
      expect(res.status, link).toBe(200)
      if (part) expect(await res.text(), link).toContain(`id="${part}"`)
    }
  })

  it('an address that is not there is a 404 in the reader’s own format', async () => {
    const a = app()
    const page = await get(a, '/no-such-page')
    expect(page.status).toBe(404)
    expect(await page.text()).toContain('<meta name="robots" content="noindex">')
    expect((await get(a, '/no-such-page', { accept: 'text/markdown' })).headers.get('content-type')).toContain(
      'text/markdown',
    )
    expect((await get(a, '/no-such-page', { accept: '*/*' })).headers.get('content-type')).toContain('application/json')
  })

  it('a slash at the end and the old legal addresses are sent on', async () => {
    const a = app()
    expect((await get(a, '/docs/')).headers.get('location')).toBe('https://api.qa/docs')
    expect((await get(a, '/privacy')).headers.get('location')).toBe('https://api.qa/legal#privacy')
  })

  it('robots.txt and sitemap.xml are files, not domains to check', async () => {
    const asked: string[] = []
    const a = app({ externalFetcher: (url, init) => (asked.push(url), good(url, init)) })
    expect(await text(a, '/robots.txt')).toContain('Sitemap: https://api.qa/sitemap.xml')
    expect(await text(a, '/sitemap.xml')).toContain('<loc>https://api.qa/checks/llms-txt</loc>')
    expect(asked).toEqual([])
  })

  it('the example of our own llms.txt is what we really answer', async () => {
    const real = (await text(app(), '/llms.txt', '*/*')).replace(/\s*\n> */g, ' ').replace(/\s+/g, ' ')
    const shown = CHECKS.find((c) => c.id === 'llms-txt')!
      .ex.filter((l) => l.startsWith('>'))
      .map((l) => l.slice(2))
      .join(' ')
    expect(shown.length).toBeGreaterThan(20)
    expect(real).toContain(shown)
  })
})

describe('the files the pages ask for', () => {
  it('are all built', () => {
    const out = mkdtempSync(join(tmpdir(), 'site-'))
    try {
      execFileSync('node', [join(root, 'scripts/build-site.mjs'), out], { stdio: 'pipe' })
      const asked = new Set([...site.homePage('v1').matchAll(/(?:href|src)="\/_site\/([^"?]+)/g)].map((m) => m[1]!))
      expect([...asked].sort()).toEqual(['geist-mono.woff2', 'geist.woff2', 'site.css', 'site.js'])
      for (const file of asked) expect(existsSync(join(out, file)), file).toBe(true)
      // The page shown while a check runs has one more, which no other page asks for.
      expect(existsSync(join(out, 'wait.js'))).toBe(true)
      expect(site.reportStart('good.example', 'v1')).toContain('src="/_site/wait.js?v=v1"')
      expect(site.homePage('v1')).not.toContain('wait.js')
      const css = readFileSync(join(out, 'site.css'), 'utf8')
      for (const m of css.matchAll(/url\(\.?\/?([^)"']+\.woff2)\)/g))
        expect(existsSync(join(out, m[1]!)), m[1]).toBe(true)
      // The docs, the pricing table and three.js aren't in the script every page loads.
      const js = readFileSync(join(out, 'site.js'), 'utf8')
      expect(js).not.toContain('These terms are between you')
      expect(js).not.toContain('WebGLRenderer')
      // Nothing is fetched from anyone else.
      expect(site.homePage('v1')).not.toMatch(/<(?:script|link)[^>]+(?:src|href)="https?:\/\/(?!api\.qa)/)
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('a report', () => {
  it('has the grade in its title, its picture and its data', async () => {
    const html = await text(app(), '/good.example')
    expect(html).toContain('<title>good.example gets an A+ from api.qa</title>')
    expect(html).toMatch(/og:image" content="https:\/\/api\.qa\/og\/good\.example\.png\?v=[0-9a-f]{12}"/)
    const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!) as {
      reviewRating: { alternateName: string }
    }
    expect(data.reviewRating.alternateName).toBe('A+')
  })

  it('shows what an API answered without running it', async () => {
    const evil =
      '# hi </script><script>alert(1)</script><img src=x onerror=alert(2)> "\' & more words so that it is long enough to count as a real description of an API.'
    const routes = goodTargetRoutes()
    routes['GET /llms.txt'] = () => ({ status: 200, contentType: 'text/markdown', body: evil })
    const html = await text(app({ externalFetcher: makeFetcher(routes) }), '/good.example')
    expect(html).toContain('alert(1)')
    expect(html).not.toContain('<script>alert')
    expect(html).not.toContain('<img src=x')
    expect(
      JSON.parse(/<script type="application\/json" id="rp-data">([\s\S]*?)<\/script>/.exec(html)![1]!),
    ).toMatchObject({ target: 'https://good.example' })
  })

  it('still stands when the checker leaves fields out or adds a check we have no words for', () => {
    const { gradeNotes: _n, seed: _s, attestation: _a, ...bare } = structuredClone(site.SAMPLES[2]!)
    const r = {
      ...bare,
      checks: undefined,
      evidence: undefined,
      axScore: {
        items: [
          ...bare.axScore.items.slice(1),
          { item: 11, id: 'brand-new', title: 'Does it do the new thing?', verdict: 'fail' },
        ],
      },
    }
    const html = site.reportPage(r as unknown as site.Report, 'v1')
    expect(html).toContain('Does it do the new thing?')
    expect(html).not.toMatch(/undefined|NaN/)
  })

  it('is a page that says so when nothing answered, not an F', async () => {
    const down: Fetcher = () => Promise.reject(new Error('connection refused'))
    const html = await text(app({ externalFetcher: down }), '/down.example')
    expect(html).toContain('<title>Nothing answered at down.example</title>')
    expect(html).not.toContain('gets an F')
    expect(await text(app({ externalFetcher: down }), '/down.example', '*/*')).toContain(
      'Nothing answered at down.example',
    )
  })

  it('says to wait, as a page, while a domain is cooling down', async () => {
    const cooldown = new MemoryCooldown(60_000)
    await cooldown.reserve('good.example')
    const res = await get(app({ cooldown }), '/good.example')
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(await res.text()).toMatch(/Try again in \d+ seconds/)
  })

  it('refuses a private address as a page too', async () => {
    const res = await get(app(), '/localhost.local')
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Only an address on the public internet can be checked.')
  })

  it('answers a browser when the check itself breaks, the way it answers a script', async () => {
    // A signing key that can't be read stops every check before it asks anything.
    const broken = (): App => createApp({ SIGNING_KEY: 'not a key' }, { externalFetcher: good, externalDelayMs: 0 })
    const script = await get(broken(), '/good.example', { accept: '*/*' })
    expect(script.status).toBe(500)
    const browsers: Record<string, string>[] = [{ accept: HTML }, { accept: HTML, 'sec-fetch-mode': 'navigate' }]
    for (const headers of browsers) {
      const res = await get(broken(), '/good.example', headers)
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual(await script.clone().json())
    }
  })
})

describe('a check that takes a while', () => {
  const slow =
    (fail = false): Fetcher =>
    async (url, init) => {
      await new Promise((r) => setTimeout(r, 120))
      if (fail) throw new Error('gone')
      return good(url, init)
    }
  const browser = { accept: HTML, 'sec-fetch-mode': 'navigate' }

  it('shows a browser the top of the page first and the report on the same page', async () => {
    const res = await get(app({ externalFetcher: slow() }), '/good.example', browser)
    const reader = res.body!.getReader()
    const first = new TextDecoder().decode((await reader.read()).value)
    expect(first).toContain('id="wait"')
    expect(first).not.toContain('id="report"')
    let rest = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      rest += new TextDecoder().decode(value)
    }
    expect(rest).toContain('#wait{display:none}')
    expect(rest).toContain('id="report"')
    expect(rest).toContain('ClaimReview')
    expect(rest.trimEnd()).toMatch(/<\/html>$/)
  }, 20_000)

  it('puts the same field behind the top of the page with a report, without one, and while it waits', async () => {
    // The script draws the field in the .glow layer. A top without the layer is flat and still.
    const tops = (html: string): string[] => html.match(/<section class="rh[^"]*">.{0,40}/g) ?? []
    const cooldown = new MemoryCooldown(60_000)
    await cooldown.reserve('busy.example')
    const down: Fetcher = () => Promise.reject(new Error('connection refused'))
    const pages: [string, string, number][] = [
      ['a report', await text(app(), '/good.example'), 1],
      ['nothing answered', await text(app({ externalFetcher: down }), '/down.example'), 1],
      ['cooling down', await text(app({ cooldown }), '/busy.example'), 1],
      ['a private address', await text(app(), '/localhost.local'), 1],
      ['waiting, then a report', await (await get(app({ externalFetcher: slow() }), '/good.example', browser)).text(), 2],
      ['waiting, then nothing', await (await get(app({ externalFetcher: slow(true) }), '/good.example', browser)).text(), 2],
    ]
    for (const [name, html, n] of pages) {
      expect(tops(html), name).toHaveLength(n)
      for (const top of tops(html)) expect(top, name).toMatch(/^<section class="rh dk down"><div class="glow"/)
    }
  }, 20_000)

  it('tells the page each request as the check makes it, and what came back', async () => {
    const whole = async (a: App, headers: Record<string, string> = browser) => {
      const res = await get(a, '/good.example', headers)
      return { res, html: await res.text() }
    }
    const { res, html } = await whole(app({ externalFetcher: slow() }))
    // Only the waiting page asks for the script that prints them, and it has the window they're printed in.
    expect(html).toContain('<script type="module" async src="/_site/wait.js')
    expect(html).toContain('<div class="gterm asks"><p class="gcmd"><code><i>$ </i>curl https://api.qa/good.example</code>')
    const told = [...html.matchAll(/<script>self\.AXW&&AXW\((.*?)\)<\/script>/g)].map((m) => JSON.parse(m[1]!) as number | [number, ...unknown[]])
    const asked = told.filter((e): e is [number, string, string, string] => Array.isArray(e) && typeof e[1] === 'string')
    const answered = told.filter((e): e is [number, number] => Array.isArray(e) && typeof e[1] === 'number')
    expect(asked.length).toBeGreaterThan(5)
    expect(asked[0]).toEqual([0, 'GET', '/', '*/*'])
    // Every request is told twice, in order: when it's made and when it's answered. They are the report's own requests.
    expect(answered.map((e) => e[0]).sort((x, y) => x - y)).toEqual(asked.map((e) => e[0]))
    expect(answered.every((e) => e[1] === 200 || e[1] === 404 || e[1] === 402)).toBe(true)
    const report = JSON.parse(/<script type="application\/json" id="rp-data">(.*?)<\/script>/s.exec(html)![1]!) as { evidence: { items: unknown[] } }
    expect(asked).toHaveLength(report.evidence.items.length)
    // The last word is that it's done, and it comes before the report.
    expect(told.at(-1)).toBe(0)
    expect(html.indexOf('AXW(0)')).toBeLessThan(html.indexOf('id="report"'))
    expect(html.lastIndexOf('AXW([')).toBeLessThan(html.indexOf('AXW(0)'))
    // A line is worth something only as it happens, so nobody on the way may hold the page back to pack it.
    expect(res.headers.get('cache-control')).toBe('no-store, no-transform')
    expect(res.headers.get('content-encoding')).toBeNull()
    expect((await whole(app({ externalFetcher: slow() }), { ...browser, 'cf-connecting-ip': '::1' })).res.headers.get('content-encoding')).toBe('identity')
    // Nothing answering is told as it is.
    const none = await whole(app({ externalFetcher: slow(true) }))
    expect(none.html).toMatch(/AXW\(\[0,0\]\)/)
    expect(none.html).not.toMatch(/AXW\(\[\d+,200\]\)/)
    // The home page's own script watches the same way.
    expect((await whole(app({ externalFetcher: slow() }), { accept: HTML, 'x-watch': '1' })).html).toContain('AXW([0,"GET","/","*/*"])')
  }, 30_000)

  it('says none of that to anyone who isn’t watching', async () => {
    for (const accept of [HTML, 'application/json', 'text/markdown', '*/*']) {
      const res = await get(app({ externalFetcher: slow() }), '/good.example', { accept })
      const body = await res.text()
      expect(body, accept).not.toContain('AXW')
      expect(body, accept).not.toContain('wait.js')
      expect(res.headers.get('cache-control'), accept).toBeNull()
    }
    // A script that says it navigates but wants JSON gets JSON.
    const res = await get(app({ externalFetcher: slow() }), '/good.example', { accept: 'application/json', 'sec-fetch-mode': 'navigate', 'x-watch': '1' })
    expect(res.headers.get('content-type')).toContain('application/json')
    expect((await res.json()).grade).toBe('A+')
  }, 30_000)

  it('gives a link preview the whole page at once, because it only reads the title', async () => {
    const html = await text(app({ externalFetcher: slow() }), '/good.example')
    expect(html).toContain('<title>good.example gets an A+ from api.qa</title>')
    expect(html).not.toContain('id="wait"')
  }, 20_000)
})

describe('typing a domain', () => {
  it('goes to that domain’s own page, with or without a script', async () => {
    // Every form is a real one: without a script the browser asks for /?domain=…
    for (const path of PAGES) {
      const forms = (await text(app(), path)).match(/<form[^>]*data-run[^>]*>.*?<\/form>/gs) ?? []
      for (const f of forms) {
        expect(f, path).toMatch(/^<form[^>]* action="\/"/)
        expect(f, path).toContain('name="domain"')
      }
      if (path === '/') expect(forms).toHaveLength(2)
    }
    const to = async (q: string, accept = HTML) => {
      const res = await get(app(), `/?${q}`, { accept })
      return res.status === 303 ? res.headers.get('location') : res.status
    }
    expect(await to('domain=good.example')).toBe('/good.example')
    expect(await to(`domain=${encodeURIComponent('https://www.Good.example/')}`)).toBe('/good.example')
    // The link the old pages had.
    expect(await to('run=good.example')).toBe('/good.example')
    // Not a domain: the home page, as before.
    expect(await to('domain=nonsense')).toBe(200)
    expect(await to(`domain=${encodeURIComponent('a b')}`)).toBe(200)
    // A pasted address with a path is that domain.
    expect(await to(`domain=${encodeURIComponent('good.example/docs?x=1')}`)).toBe('/good.example')
    expect(await to('domain=')).toBe(200)
  })

  it('changes nothing for an agent that asks for the home page', async () => {
    for (const accept of ['*/*', 'text/markdown', 'application/json']) {
      const plain = await get(app(), '/', { accept })
      const typed = await get(app(), '/?domain=good.example', { accept })
      expect(typed.status, accept).toBe(plain.status)
      expect(typed.headers.get('content-type'), accept).toBe(plain.headers.get('content-type'))
      expect(await typed.text(), accept).toBe(await plain.text())
    }
  })

  it('never puts it among the home page’s own three reports', async () => {
    const cache = new ReportCache(new MemoryKV(), 300)
    const a = app({ cache })
    const tabs = async () => [...(await text(a, '/')).matchAll(/<button[^>]*role="tab"[^>]*data-d="([^"]+)"/g)].map((m) => m[1])
    const before = await tabs()
    expect(before).toHaveLength(3)
    await text(a, '/good.example')
    expect(await cache.getSample('good.example')).toBeNull()
    expect(await tabs()).toEqual(before)
  })

  it('and trying again is the same address, so the check runs on its own page', async () => {
    const html = await text(app({ externalFetcher: () => Promise.reject(new Error('down')) }), '/down.example')
    expect(html).toContain('href="/down.example"')
    expect(html).not.toContain('?run=')
  })
})

describe('share images', () => {
  const drawn = (cache = new ReportCache(new MemoryKV(), 300)) => {
    const svgs: string[] = [],
      asked: string[] = []
    const a = app({
      cache,
      externalFetcher: (url, init) => (asked.push(url), good(url, init)),
      png: async (svg) => (svgs.push(svg), new Uint8Array([1])),
    })
    return { a, svgs, asked }
  }

  it('show the saved report, and never change once they have its fingerprint', async () => {
    const { a, svgs } = drawn()
    const src = /og:image" content="https:\/\/api\.qa([^"]+)"/.exec(await text(a, '/good.example'))![1]!
    const res = await get(a, src)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toContain('immutable')
    expect(svgs[0]).toContain('good.example')
    expect(svgs[0]).toContain('10 of 10')
  })

  it('never start a check', async () => {
    const { a, svgs, asked } = drawn()
    const res = await get(a, '/og/never-asked.example.png?v=abc')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).not.toContain('immutable')
    expect(svgs[0]).not.toContain('never-asked')
    expect(asked).toEqual([])
  })

  it('draw the site’s own picture for a name that isn’t a domain, without looking it up', async () => {
    const looked: string[] = []
    class Watched extends MemoryKV {
      override async get(key: string): Promise<string | null> {
        looked.push(key)
        // What Workers KV does with a key over 512 bytes.
        if (key.length > 512) throw new Error('KV GET failed: 414 UTF-8 encoded length exceeds key length limit of 512.')
        return super.get(key)
      }
    }
    const { a, svgs } = drawn(new ReportCache(new Watched(), 300))
    for (const name of ['a'.repeat(600), `${'a'.repeat(300)}.example`, 'not a domain', 'a/b.example']) {
      const res = await get(a, `/og/${encodeURIComponent(name).replace(/%2F/g, '/')}.png`)
      expect(res.status, name).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/png')
    }
    expect(svgs).toHaveLength(4)
    expect(new Set(svgs)).toEqual(new Set([homeImage()]))
    expect(looked).toEqual([])
  })

  it('can’t be made to say something else', async () => {
    const { a, svgs } = drawn()
    await get(a, '/og/api.qa.png?grade=F&title=nonsense')
    expect(svgs[0]).not.toMatch(/nonsense|grade=F/)
  })
})

describe('the home page’s reports', () => {
  it('are the newest ones it has seen, and never one where nothing answered', async () => {
    const cache = new ReportCache(new MemoryKV(), 300)
    let up = true
    const day = Date.parse('2030-01-01T00:00:00Z')
    const a = app({
      cache,
      now: () => day,
      externalFetcher: (url, init) =>
        up
          ? makeFetcher(goodTargetRoutes('https://example.com'), 'https://example.com')(url, init)
          : Promise.reject(new Error('down')),
    })
    expect(await text(a, '/')).toContain('data-d="example.com" data-g="F"')
    await text(a, '/example.com')
    const kept = await cache.getSample('example.com')
    expect(kept?.grade).toBe('A+')
    // The recorded report is from 29 December 2026, and this one is stamped with today's date.
    await cache.putSample('example.com', { ...kept!, verifiedAt: '2030-01-01T00:00:00.000Z' })
    expect(await text(a, '/')).toContain('data-d="example.com" data-g="A+"')
    up = false
    await text(
      app({ cache: new ReportCache(new MemoryKV(), 300), externalFetcher: () => Promise.reject(new Error('down')) }),
      '/example.com',
    )
    expect((await cache.getSample('example.com'))?.grade).toBe('A+')
  })

  it('open with a fix from the first report that needs one, even when the others are perfect', () => {
    const [ax, qa, ex] = site.SAMPLES as [site.Report, site.Report, site.Report]
    const perfect = { ...qa, target: ax.target }
    expect(words(site.homePage('v1', [perfect, qa, ex]))).toContain('one that example.com still has')
    expect(site.homePage('v1', [perfect, qa])).not.toContain('Every no comes with')
  })
})

describe('opening one of the home page’s reports', () => {
  const browser = { accept: HTML, 'sec-fetch-mode': 'navigate' }
  const day = Date.parse('2030-01-01T00:00:00Z')
  const recorded = site.SAMPLES.find((s) => site.host(s) === 'example.com')!
  const answers = makeFetcher(goodTargetRoutes('https://example.com'), 'https://example.com')
  /** An app whose check can be counted and switched off. */
  const made = (up = true) => {
    const cache = new ReportCache(new MemoryKV(), 300)
    const state = { asked: 0, up }
    const a = app({
      cache,
      now: () => day,
      externalFetcher: (url, init) => {
        state.asked++
        return state.up ? answers(url, init) : Promise.reject(new Error('down'))
      },
    })
    return { a, cache, state }
  }

  it('shows a browser the kept one at once, under its own date, and checks nothing to do it', async () => {
    const { a, cache, state } = made()
    const res = await get(a, '/example.com', browser)
    const page = await res.text()
    expect(res.status).toBe(200)
    expect(res.headers.get('x-cache')).toBe('STALE')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('age')).toBe(String(Math.floor((day - Date.parse(recorded.verifiedAt)) / 1000)))
    expect(page).toContain('id="report"')
    expect(page).toContain(`data-grade="${recorded.grade}"`)
    expect(page).toContain(`datetime="${recorded.verifiedAt}"`)
    // the page is told to ask for the new one itself
    expect(page).toContain('self.AXagain=1')
    expect(page).not.toContain('id="wait"')
    expect(state.asked).toBe(0)
    expect(await cache.getDomain('example.com', day)).toBeNull()
  })

  it('gives the page the new one when it asks, and a browser that comes while that’s saved gets it as it is', async () => {
    const { a, state } = made()
    await get(a, '/example.com', browser)
    const again = await (await get(a, '/example.com', { accept: HTML, 'x-watch': '1' })).text()
    expect(state.asked).toBeGreaterThan(0)
    expect(again).toContain('id="report"')
    expect(again).toContain('data-grade="A+"')
    expect(again).not.toContain('self.AXagain=1')
    const asked = state.asked
    const res = await get(a, '/example.com', browser)
    const page = await res.text()
    expect(res.headers.get('x-cache')).toBe('HIT')
    expect(page).toContain('data-grade="A+"')
    expect(page).not.toContain('self.AXagain=1')
    expect(state.asked).toBe(asked)
  })

  it('keeps the kept one, and its date, when the new check finds nothing there', async () => {
    const { a, cache, state } = made(false)
    const again = await (await get(a, '/example.com', { accept: HTML, 'x-watch': '1' })).text()
    expect(state.asked).toBeGreaterThan(0)
    // nothing the page could put in the old one's place
    expect(again).not.toContain('id="report"')
    expect(await cache.getSample('example.com')).toBeNull()
    const page = await (await get(a, '/example.com', browser)).text()
    expect(page).toContain(`data-grade="${recorded.grade}"`)
    expect(page).toContain(`datetime="${recorded.verifiedAt}"`)
    expect(page).toContain('self.AXagain=1')
    // and nothing else is told anything different: the JSON still has what the check found
    expect(await (await get(a, '/example.com', { accept: 'application/json' })).json()).toMatchObject({ grade: 'F' })
  })

  it('still makes a script, a crawler and the JSON wait for a new check, as before', async () => {
    const others: Record<string, string>[] = [{ accept: 'application/json' }, { accept: HTML }, { accept: 'text/markdown' }, { accept: 'application/json', 'sec-fetch-mode': 'navigate' }]
    for (const headers of others) {
      const { a, state } = made()
      const body = await (await get(a, '/example.com', headers)).text()
      expect(state.asked).toBeGreaterThan(0)
      expect(body).not.toContain('self.AXagain=1')
      expect(body).toContain('A+')
    }
  })

  it('is only for those reports: any other domain is checked while the browser waits', async () => {
    const { a, state } = made()
    const page = await (await get(a, '/good.example', browser)).text()
    expect(state.asked).toBeGreaterThan(0)
    expect(page).not.toContain('self.AXagain=1')
  })
})

describe('POST /verify', () => {
  const post = (a: App, accept: string): Promise<Response> =>
    a.fetch(
      new Request('https://api.qa/verify', {
        method: 'POST',
        headers: { accept, 'content-type': 'application/json' },
        body: JSON.stringify({ target: 'https://good.example' }),
      }),
    )

  it('answers a script as it did before the site: the checker’s own markdown, or the JSON', async () => {
    const a = app({ cache: new ReportCache(new MemoryKV(), 300) })
    const json = await post(a, 'application/json')
    expect(json.headers.get('content-type')).toContain('application/json')
    const report = (await json.json()) as VerificationReport
    expect(report.$type).toBe('VerificationReport')
    // The second answer is the saved report, so it's the same one.
    for (const accept of ['*/*', 'text/markdown']) {
      const md = await post(a, accept)
      expect(md.headers.get('content-type')).toContain('text/markdown')
      expect(await md.text()).toBe(reportMarkdown(report))
    }
    // GET /{domain} is the address the site shows, so it has the site's words.
    expect(await text(a, '/good.example', '*/*')).toBe(site.reportMd(report))
  })
})

describe('what the pages promise', () => {
  afterEach(() => {
    vi.doUnmock('../src/site/launch.js')
    vi.resetModules()
  })
  /** Every page and a report, as people and agents read them, with the switches set. */
  const read = async (on: boolean): Promise<string> => {
    vi.resetModules()
    vi.doMock('../src/site/launch.js', () => ({
      LAUNCH: { checkout: on, monitors: on, rejudge: on, publishedKey: on },
    }))
    const s = await import('../src/site/serve.js')
    const pages = ['checks', 'how', 'docs', 'pricing', 'legal'].map((p) => s.sitePage(p, 'v1')!)
    return [s.homePage('v1'), s.reportPage(s.SAMPLES[0]!, 'v1'), ...pages.map((p) => p.html + p.md)].join('\n')
  }

  it('while a part isn’t ready, no page sends anyone to it', async () => {
    const all = await read(false)
    expect(all).not.toContain('api.qa/monitors')
    expect(all).not.toContain('autonomous-qa rejudge')
    expect(all).not.toContain('the signature breaks')
    expect(all).toContain('mailto:team@do.industries')
  })

  it('and once it is, they do', async () => {
    const all = await read(true)
    expect(all).toContain('api.qa/monitors')
    expect(all).toContain('autonomous-qa rejudge')
    expect(all).toContain('the signature breaks')
    expect(all).toContain('Set up monitoring')
  })
})
