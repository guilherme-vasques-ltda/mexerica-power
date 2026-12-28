import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { deleteComposioAccount } from '@/lib/personal-credentials/composio'
import { requireTeamRole } from '@/middleware/auth'
import { connectorOAuthReady } from '@/models'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { ComposioIntegrationBinding } from '@/models'
import type { Hono } from 'hono'
import type { ObjectId } from 'mongodb'

type TeamRoutes = Hono<{ Variables: TeamAuthVariables }>

/** Lets the desktop cancel a pending grant when its dialog closes before the
 * approval in the browser. Idempotent. */
export function registerOAuthCancel(
  routes: TeamRoutes,
  requests: () => { deleteOne(filter: { _id: string; teamId: ObjectId }): Promise<unknown> },
) {
  routes.delete('/start-oauth/:state', requireTeamRole('ADMINISTRATOR'), async (c) => {
    const state = c.req.param('state')

    if (!/^[a-f0-9]{1,128}$/i.test(state)) {
      throw new AppError(400, 'invalid_state', 'Invalid state token')
    }
    await requests().deleteOne({ _id: state, teamId: parseObjectId(c.get('teamId'), 'teamId') })

    return c.body(null, 204)
  })
}

type ComposioOwner = { _id: string; teamId: ObjectId; requesterUserId: string }

/** `registerOAuthCancel` for a grant Composio holds: its connection is deleted too. Pass `requests`
 * as an arrow, so a test double put in place after the import is the one used. */
export function registerComposioOAuthCancel(
  routes: TeamRoutes,
  provider: 'figma' | 'supabase' | 'trello' | 'vercel',
  requests: () => {
    findOneAndDelete(filter: ComposioOwner): Promise<{ composioAccountId: string } | null>
  },
) {
  routes.delete('/start-oauth/:state', requireTeamRole('ADMINISTRATOR'), async (c) => {
    const owner = {
      _id: c.req.param('state'),
      teamId: parseObjectId(c.get('teamId'), 'teamId'),
      requesterUserId: c.get('userId'),
    }
    const pending = await requests().findOneAndDelete(owner)
    // Once the browser step ran, the grant waits as a staged record instead. A
    // cancel or timeout must discard that too, or its Composio connection stays
    // behind holding a live grant that no binding lists or disconnects.
    const staged = pending
      ? null
      : await connectorOAuthReady().findOneAndDelete({ ...owner, provider })
    const accountId = pending?.composioAccountId ?? staged?.binding.composioAccountId

    if (typeof accountId === 'string') await deleteComposioAccount(accountId)

    return c.body(null, 204)
  })
}

/** What the team sees of a connection held at Composio. */
export function composioIntegrationView(binding: ComposioIntegrationBinding) {
  return {
    id: binding.id.toHexString(),
    label: binding.label,
    handle: binding.handle,
    email: binding.email,
    authorizedBy: binding.authorizedBy,
    createdAt: binding.createdAt,
  }
}
