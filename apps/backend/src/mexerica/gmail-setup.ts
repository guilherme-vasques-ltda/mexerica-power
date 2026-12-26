import { config } from '@/config'
import { parseObjectId } from '@/lib/objectid'
import { personalCredentials, teamByosBindings } from '@/models'

import { chatConnectAvailable } from './chat-connect'
import { directGoogleOAuthEnabled } from './google-direct-oauth'

// A private owner turn only. Selection is checked separately in list_credentials.
// The absence of a selected account alone does not mean the person needs to connect again.
export async function gmailSetup({ teamId, userId }: { teamId: string; userId: string }) {
  const existing = await personalCredentials().findOne(
    { userId, provider: 'gmail', $or: [{ teamId }, { teamId: { $exists: false } }] },
    { projection: { _id: 1 } },
  )

  if (existing) return 'already-connected'
  if (directGoogleOAuthEnabled()) {
    const team = await teamByosBindings().findOne(
      { _id: parseObjectId(teamId, 'teamId') },
      { projection: { 'googleOAuthClient.clientId': 1 } },
    )

    if (team?.googleOAuthClient?.clientId) return 'integration'
  }
  if (chatConnectAvailable()) return 'check-plugins'
  if (config.byos.composio.apiKey?.trim()) return 'integration'

  return 'unavailable'
}
