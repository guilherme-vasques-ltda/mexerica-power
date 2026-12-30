// What connecting Google to an account keeps, for the registry: the request waiting for the
// person to finish in the app, and the record of each connect and removal of a sign-in method.
import { providerSettings } from '@/lib/identity/social'

import { eraseAppleGrants } from '../apple-grants'
import { removeGoogleLinks } from '../google-link'
import { eraseSocialLinkConfirmations } from '../social-link-confirmation'

import type { TeamDataEntry } from './registry'

export const GOOGLE_LINK_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_apple_grants',
    holds:
      'The sealed token that ends the authorization a person gave Sign in with Apple, only on a server that erases deleted accounts in full',
    exported: false,
    why: 'A credential of one person with this server',
    // Throws until Apple confirms, which holds the account's erasure.
    eraseAccount: (userId) => eraseAppleGrants(userId, () => providerSettings('apple')),
    expiresWithin: '24 hours for a sign-in that was never finished; the rest go with the account',
  },
  {
    collection: 'mexerica_social_link_confirmations',
    holds: 'Pending email confirmations for adding a sign-in method to an account',
    exported: false,
    why: 'An expiring account-scoped sign-in request, not team data',
    eraseAccount: eraseSocialLinkConfirmations,
    expiresWithin: '5 minutes for the request and its email code',
  },
  {
    collection: 'mexerica_google_links',
    holds:
      "A person's pending request to connect a social provider (which sign-in session asked, with the provider id until it finishes, at most 10 minutes) and a record of each connect or disconnect of a sign-in method, with the provider and only a hash of its id",
    exported: false,
    why: 'It belongs to one person and one sign-in on this server',
    eraseAccount: removeGoogleLinks,
    expiresWithin: '10 minutes for a pending request; the records go with the account',
  },
]
