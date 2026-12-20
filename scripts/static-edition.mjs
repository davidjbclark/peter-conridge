import { siteDigest } from './rendered-edition.mjs'

// This pin is independent of the checkout. A change to it requires owner
// review of the proposed edition before publication.
const approved = 'bc55f7a0dd8a45a9d38a32244221f5efce07c5d64bd7ffc6e405f9972d2c0bf4'

export function verifySite(root = 'site') {
  if (siteDigest(root) !== approved) throw new Error('Website differs from the reviewed edition')
  return approved
}

if (import.meta.main) console.log('Verified website', verifySite())
