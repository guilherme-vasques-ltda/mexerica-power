import { config } from '@/config'
import { AppError } from '@/lib/errors'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/**
 * Deleting for good is the person's alone, signed in to the app: any CLI token, an agent run or a
 * preview is refused, since a bot may hold any of them.
 */
export function personOnly(c: Context<{ Variables: AuthVariables }>) {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'storage_person_only', 'Only the person can do this')
}

export function objectUrl(ticket: string): string {
  const base = config.agent.publicBackendUrl ?? config.auth.publicBaseUrl

  return `${base.replace(/\/$/u, '')}/mexerica-storage/objects/${ticket}`
}
