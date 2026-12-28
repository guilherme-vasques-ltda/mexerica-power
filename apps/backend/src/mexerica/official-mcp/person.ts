import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'

import { currentEntry } from './membership'

import type { AuthVariables } from '@/lib/identity/request-variables'

/**
 * Only the person, signed in to the app: a CLI token, an agent run or a conversation's runtime
 * token is refused with `code`, since a Bot may hold any of them.
 */
export const personSession = (code: string) =>
  createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (
      !c.get('sessionId') ||
      c.get('cliToken') ||
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('previewCredentialLimit')
    ) {
      throw new AppError(403, code, 'Only the person, in the app, can do this')
    }
    await next()
  })

/** The person and their current entry in the team. */
export async function currentOwner(c: { get: (key: 'teamId' | 'userId') => string }) {
  const teamId = c.get('teamId')
  const userId = c.get('userId')
  const membership = await currentEntry(teamId, userId)

  if (membership === null) throw new AppError(403, 'forbidden', 'Only a member of this team')

  return { teamId, userId, membership }
}
