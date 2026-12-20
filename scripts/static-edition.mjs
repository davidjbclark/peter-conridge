import { siteDigest } from './rendered-edition.mjs'

// This pin is independent of the checkout. A change to it requires owner
// review of the proposed edition before publication.
const approved = '9cdf7b4d934379ed5fc7d38a7452ccf2f9ef0a1af58ebf4ecb826ee5a9808f90'

export function verifySite(root = 'site') {
  if (siteDigest(root) !== approved) throw new Error('Website differs from the reviewed edition')
  return approved
}

if (import.meta.main) console.log('Verified website', verifySite())
