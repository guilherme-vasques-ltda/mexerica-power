// What connecting Google to an account keeps, for the registry: the request waiting for the
// person to finish in the app, and the record of each connect and disconnect.
import { removeGoogleLinks } from '../google-link'

import type { TeamDataEntry } from './registry'

export const GOOGLE_LINK_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_google_links',
    holds:
      "A person's pending request to connect a social provider (which sign-in session asked, with the provider id until it finishes, at most 10 minutes) and a record of each legacy Google connect or disconnect, with only a hash of the Google id",
    exported: false,
    why: 'It belongs to one person and one sign-in on this server',
    eraseAccount: removeGoogleLinks,
    expiresWithin: '10 minutes for a pending request; the records go with the account',
  },
]
