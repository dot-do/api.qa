import { pinnedProfiles } from './listings-profiles.mjs'
import { observeListingProfile } from './preview-verification.mjs'

// The acceptance owner chooses one pinned profile for both deployments.
export function listingEvaluation({ profile: name, profileSha256, compileGherkin }) {
  const profile = pinnedProfiles(profileSha256).profiles.find(p => p.name === name)
  const mcp = profile?.requirements.find(r => r.id === 'mcp')
  if (typeof compileGherkin !== 'function' || mcp?.method !== 'POST' || mcp.path !== '/mcp' ||
      mcp.body?.method !== 'tools/call' || mcp.body.params?.name !== 'listings_get') {
    throw Error('Missing approved listings evaluator')
  }
  async function evaluate({ subject, source, fetcher }) {
    if (typeof source !== 'string') throw Error('Missing listing source for the deployment')
    const observations = await observeListingProfile({
      profile, source, uri: subject.path, compileGherkin, baseUrl: subject.baseUrl, fetcher,
    })
    return { ...observations, profileSha256 }
  }
  evaluate.approvedPost = Object.freeze({ path: mcp.path, body: JSON.stringify(mcp.body) })
  return Object.freeze(evaluate)
}
