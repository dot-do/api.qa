import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const profileFile = new URL('./listings.profiles.json', import.meta.url)
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
export const names = ['homes-first', 'homes-update', 'homes-withdrawn', 'jobs-first', 'jobs-update', 'jobs-withdrawn']
export const checks = ['listing', 'wrong-source', 'mcp']

export function complete(items, key, expected) {
  return Array.isArray(items) && items.length === expected.length &&
    expected.every(name => items.some(item => item[key] === name))
}

export function pinnedProfiles(pin, bytes = readFileSync(profileFile)) {
  if (sha256(bytes) !== pin) throw new Error('Listing profile pin mismatch')
  const profiles = JSON.parse(bytes)
  if (!complete(profiles, 'name', names) || profiles.some(p => !complete(p.requirements, 'id', checks))) {
    throw new Error('Incomplete matrix, expected six listing profiles with three distinct checks each')
  }
  return { profiles, bytes }
}
