import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { conversationAccess, isBot } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { BotStorageError } from './files'
import { botFolder, fileName } from './names'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'
import type { z } from 'zod'

export function unavailable(): never {
  throw new AppError(404, 'mexerica_storage_disabled', 'This server does not support this')
}

export function failed(error: unknown): never {
  if (error instanceof BotStorageError) throw new AppError(error.status, error.code, error.message)
  throw error
}

export async function json(c: Context): Promise<unknown> {
  try {
    return (await c.req.json()) as unknown
  } catch {
    throw new AppError(400, 'invalid_request', 'Invalid request')
  }
}

export function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)

  if (!result.success) throw new AppError(400, 'invalid_request', 'Invalid request')

  return result.data
}

export function folderOf(value: unknown): string {
  const folder = botFolder(value)

  if (folder === null) throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')

  return folder
}

export function nameOf(value: unknown): string {
  const name = fileName(value)

  if (name === null) throw new AppError(400, 'storage_invalid_name', 'Invalid file name')

  return name
}

/** The caller's own bot; anything else answers as if it did not exist. */
export async function ownBot(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const bot = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!bot?.teamId || !isBot(bot) || conversationAccess(bot, userId) !== 'owner')
    throw new AppError(404, 'not_found', 'Bot not found')

  return { userId, bot: { teamId: bot.teamId, sessionId: bot.sessionId, userId: bot.userId } }
}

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
