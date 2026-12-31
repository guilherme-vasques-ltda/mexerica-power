// The accounts a deleted person connected elsewhere: each is ended at its service first, and its
// row goes only once every one was confirmed.
import { endPersonalCredentials, setAsideOf } from '../../credential-ends'

import { sameId, stepsDomain } from './steps'

const COLLECTIONS = ['personal_credentials', 'personal_credential_oauth_pending']

export const accountCredentials = stepsDomain(
  'account-credentials',
  'account',
  COLLECTIONS,
  ({ id }) =>
    COLLECTIONS.map((collection) => ({
      collection,
      filter: { $or: [{ userId: sameId(id) }, { userId: setAsideOf(id) }] },
    })),
  {
    effects: ({ id }) => [
      {
        key: `credentials:${id}`,
        run: async () => {
          await endPersonalCredentials(id)

          return true
        },
      },
    ],
  },
)
