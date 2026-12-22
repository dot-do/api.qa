// Only Cloudflare deployment metadata is read here. Use the authenticated
// release operator's Wrangler and the same isolated account used for upload.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual as same } from 'node:util'
import { assemble, inspect } from './prepare.mjs'
import { digest } from './policy.mjs'

function query(owner, ...command) {
  if (!process.env.WRANGLER || !process.env.CLOUDFLARE_ACCOUNT_ID)
    throw Error('Set Wrangler and the isolated account')
  try {
    const result = execFileSync(
      process.execPath,
      [process.env.WRANGLER, ...command, '--name', owner, '--json'],
      { timeout: 30000, encoding: 'utf8', stdio: 'pipe' }
    )
    return JSON.parse(result)
  } catch {
    throw Error('platform metadata unavailable')
  }
}

// Do not use a Worker response header as the authority for which release
// owns this service. A split deployment is also outside the Test profile.
export function platform(bundle) {
  const config = JSON.parse(bundle.files.owner['wrangler.json'])
  const owner = config.name
  const version = bundle.manifest.version
  const current = query(owner, 'deployments', 'list').sort(
    (a, b) => Date.parse(b.created_on) - Date.parse(a.created_on)
  )[0]
  if (
    current?.versions.length !== 1 ||
    current.versions[0].percentage !== 100 ||
    current.versions[0].version_id !== version
  )
    throw Error('expected one active release')
  const details = query(owner, 'versions', 'view', version)
  const { script, script_runtime: runtime, bindings } = details.resources
  const matches = (type, name) => bindings.find((b) => b.type === type && b.name === name)
  const obj = matches('durable_object_namespace', 'RECORDS')
  if (
    details.id !== version ||
    !script.etag ||
    !current.created_on ||
    details.metadata.has_preview === true ||
    runtime.migration_tag !== 'v1' ||
    runtime.compatibility_date !== config.compatibility_date ||
    !same(runtime.compatibility_flags, config.compatibility_flags) ||
    bindings.length !== 5 ||
    obj?.class_name !== 'PurchaseTest' ||
    obj.script_name ||
    !matches('version_metadata', 'VERSION') ||
    Object.entries(config.vars).some(([key, value]) => matches('plain_text', key)?.text !== value)
  )
    throw Error('deployed version or bindings differ')
  return {
    deployed: current.created_on,
    script: digest(script.etag),
    deployment: digest(JSON.stringify(current)),
  }
}

export async function ready(name, owner, dir, version) {
  const bundle = await assemble(name, owner, version)
  inspect(dir, bundle)
  return bundle
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [name, owner, dir, version] = process.argv.slice(2)
  const bundle = await ready(name, owner, dir, version)
  console.log(JSON.stringify({ staged: bundle.manifest.build, ...(version && platform(bundle)) }))
}
