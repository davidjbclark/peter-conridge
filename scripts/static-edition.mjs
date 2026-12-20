import { siteDigest } from './rendered-edition.mjs'

// The owner-reviewed release is the reference, independent of the checkout.
// Changing this digest requires a separate review of the new edition.
const approved = 'bbbc621facbd51ab84886e305ad4934757d8e0eec2a2756472bddbebd8621964'

export function verifySite(root = 'site') {
  if (siteDigest(root) !== approved) throw new Error('Website differs from the reviewed edition')
  return approved
}

if (import.meta.main) console.log('Verified website', verifySite())
