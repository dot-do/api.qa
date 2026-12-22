// Independent Cloudflare-side reader. Keep records inside the remote observer.
// The candidate's projection and its own declared success are never the oracle.
import { isDeepStrictEqual as same } from 'node:util'
import requirements from './requirements.json' with { type: 'json' }

export class Unavailable extends Error {}
const nonempty = (s) => typeof s === 'string' && s.length > 0
const encoder = new TextEncoder()
async function digest(bytes) {
  const value = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(value), (x) => x.toString(16).padStart(2, '0')).join('')
}
function valid(ok) {
  if (!ok) throw new Unavailable()
}

// Reconstruct the expected page from the original bytes, independent of the
// Builder implementation. Every lookup below then has a second publisher read.
function expected(name, snapshots) {
  const [source] = snapshots
  switch (name) {
    case 'gleif':
      valid(source.data.length === 5)
      return source.data.map(({ id, attributes: a }) => {
        valid(id === a.lei && /^[0-9A-Z]{20}$/.test(id) && a.entity.legalAddress.country === 'US')
        return {
          id,
          name: a.entity.legalName.name,
          country: a.entity.legalAddress.country,
          status: a.registration.status,
          updated: a.registration.lastUpdateDate,
        }
      })
    case 'usgs':
      valid(source.metadata.count === source.features.length)
      return source.features
        .filter((f) => f.properties.type === 'earthquake' && f.properties.mag >= 2.5)
        .map(({ id, properties: p }) => ({
          id,
          magnitude: p.mag,
          time: p.time,
          updated: p.updated,
          place: p.place,
        }))
        .sort((a, b) => a.time - b.time)
    case 'crossref':
      valid(source.status === 'ok')
      return source.message.items
        .filter((r) => r.DOI && r.title?.[0] && r.publisher)
        .map((r) => ({
          id: r.DOI,
          title: r.title[0],
          publisher: r.publisher,
          created: r.created.timestamp,
        }))
    case 'npm':
      return snapshots.map((d) => {
        valid(d.name === 'wrangler' && d._id === d.name + '@' + d.version)
        return { id: d._id, version: d.version, integrity: d.dist.integrity }
      })
    case 'pypi': {
      valid(source.info.name === 'requests')
      const versions = []
      for (const [version, files] of Object.entries(source.releases)) {
        if (!/^\d+\.\d+\.\d+$/.test(version)) continue
        const dist = files.find((f) => f.packagetype === 'sdist' && !f.yanked)
        if (dist)
          versions.push({
            id: dist.filename,
            version,
            sha256: dist.digests.sha256,
            published: dist.upload_time_iso_8601,
          })
      }
      return versions.sort((a, b) => Date.parse(b.published) - Date.parse(a.published)).slice(0, 2)
    }
    default:
      throw Error('provider')
  }
}

export async function independentlyRead(name, raw) {
  const req = requirements.providers[name]
  if (
    !Array.isArray(raw) ||
    !same(
      raw.map((r) => r.url),
      req.sources
    )
  )
    throw Error('origin')
  const hashes = [],
    sources = []
  for (const row of raw) {
    if (
      row.status !== 200 ||
      !(row.bytes instanceof ArrayBuffer) ||
      !row.bytes.byteLength ||
      row.bytes.byteLength > 880000
    )
      throw Error('capture')
    const hash = await digest(row.bytes)
    if (hash !== row.sha256) throw Error('digest')
    hashes.push(hash)
    sources.push(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(row.bytes)))
  }
  const edition = await digest(encoder.encode(JSON.stringify([name, ...hashes])))
  let rows
  try {
    rows = expected(name, sources)
  } catch {
    throw new Unavailable()
  }
  valid(
    rows.length >= 2 && rows.length <= 500 && new Set(rows.map((r) => r.id)).size === rows.length
  )
  for (const r of rows)
    valid(nonempty(r.id) && Object.values(r).every((x) => nonempty(x) || Number.isFinite(x)))
  valid(rows[0][req.compare] !== rows[1][req.compare])
  return { rows, edition }
}

async function get(url) {
  const response = await fetch(url, {
    redirect: 'manual',
    headers: { Accept: 'application/json', 'User-Agent': 'api.qa/1.0 (+https://api.qa)' },
    signal: AbortSignal.timeout(12000),
  })
  valid(response.ok && response.status === 200 && response.body)
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let body = '',
    n = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      n += value.length
      valid(n <= 1500000)
      body += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel()
  }
  return JSON.parse(body + decoder.decode())
}

// Consult the publisher directly for the whole projected page, even if
// the Builder's stored bytes, digests and API replies agree with one another.
// Changes during the run leave this edition uncorroborated.
export async function corroboratePage(name, rows) {
  try {
    const snapshots = []
    for (const url of requirements.providers[name].sources) snapshots.push(await get(url))
    valid(same(rows, expected(name, snapshots)))
  } catch {
    throw new Unavailable()
  }
}

// Use a publisher-specific detail endpoint with a constrained, publisher-issued
// identifier. Never follow a URL supplied in an upstream record.
export async function corroborate(name, r) {
  const id = encodeURIComponent(r.id)
  try {
    if (name === 'gleif') {
      const { data } = await get('https://api.gleif.org/api/v1/lei-records/' + id)
      const a = data.attributes
      valid(
        data.id === r.id &&
          a.entity.legalName.name === r.name &&
          a.entity.legalAddress.country === r.country &&
          a.registration.status === r.status &&
          a.registration.lastUpdateDate === r.updated
      )
    } else if (name === 'usgs') {
      valid(/^[a-zA-Z0-9_-]+$/.test(r.id))
      const event = await get(
        'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventid=' + id
      )
      const p = event.properties
      valid(
        event.id === r.id &&
          p.mag === r.magnitude &&
          p.time === r.time &&
          p.place === r.place &&
          p.updated === r.updated
      )
    } else if (name === 'crossref') {
      valid(/^10\.\d+\/.+/.test(r.id))
      const { message: m } = await get('https://api.crossref.org/works/' + id)
      valid(
        m.DOI === r.id &&
          m.publisher === r.publisher &&
          m.title[0] === r.title &&
          m.created.timestamp === r.created
      )
    } else if (name === 'npm') {
      valid(/^[0-9][0-9A-Za-z.+-]*$/.test(r.version))
      const p = await get('https://registry.npmjs.org/wrangler/' + encodeURIComponent(r.version))
      valid(p._id === r.id && p.version === r.version && p.dist.integrity === r.integrity)
    } else if (name === 'pypi') {
      const release = await get(
        'https://pypi.org/pypi/requests/' + encodeURIComponent(r.version) + '/json'
      )
      valid(
        release.info.version === r.version &&
          release.urls.some(
            (f) =>
              f.filename === r.id &&
              f.digests.sha256 === r.sha256 &&
              f.upload_time_iso_8601 === r.published &&
              f.packagetype === 'sdist' &&
              !f.yanked
          )
      )
    } else throw Error('unknown provider')
  } catch {
    throw new Unavailable()
  }
}
