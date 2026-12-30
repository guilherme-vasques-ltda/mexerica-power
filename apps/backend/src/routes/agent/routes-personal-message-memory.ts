// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { createMemoryRecord } from '@/lib/agent/memory-native/store/records'
import { AppError } from '@/lib/errors'
import {
  PERSONAL_MEMORY_TEXT_LIMIT,
  personalMessageDraft,
  personalMessageTask,
} from '@/mexerica/memory-control/personal-message'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import { agent } from './router'
import { resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const route = '/conversations/:sessionId/personal-memory'
const identifier = z.string().min(1).max(200)
const confirmation = z
  .object({
    messageId: identifier,
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
    text: z.string().trim().min(1).max(PERSONAL_MEMORY_TEXT_LIMIT),
  })
  .strict()

async function task(c: Context<{ Variables: AuthVariables }>) {
  if (!fromSignedInApp(c) || c.get('previewTurnKey'))
    throw new AppError(403, 'forbidden', 'Sign in to manage your memories')
  const teamId = await resolveVerifiedTeamId(c, c.req.query('teamId'))

  if (!teamId) throw new AppError(403, 'forbidden', 'Select a team you belong to')
  const sessionId = identifier.safeParse(c.req.param('sessionId'))

  if (!sessionId.success) throw new AppError(400, 'invalid_request', 'Invalid conversation')
  c.header('Cache-Control', 'no-store')

  return { userId: c.get('userId'), teamId: teamId.toLowerCase(), sessionId: sessionId.data }
}

agent.get(route, async (c) => {
  const owner = await task(c)
  const id = c.req.query('messageId')

  if (id === undefined) return c.json({ eligible: await personalMessageTask(owner) })
  const messageId = identifier.safeParse(id)

  if (!messageId.success) throw new AppError(400, 'invalid_request', 'Invalid message')
  const draft = await personalMessageDraft({ ...owner, messageId: messageId.data })

  if (!draft) throw new AppError(404, 'not_found', 'Message unavailable for personal memory')

  return c.json(draft)
})

agent.post(route, async (c) => {
  const { userId, teamId, sessionId } = await task(c)
  const input = confirmation.safeParse(await c.req.json().catch(() => null))

  if (!input.success) throw new AppError(400, 'invalid_request', 'Invalid personal memory')
  const { text, ...ownerConfirmation } = input.data
  const result = await createMemoryRecord({
    scope: 'personal',
    source: 'save_memory',
    type: 'fact',
    ownerUserId: userId,
    teamId,
    conversationId: sessionId,
    text,
    ownerConfirmation,
  })

  // Store errors for model tools can include user-entered reasons from old records.
  if (!result.ok) throw new AppError(409, 'conflict', 'Could not save this personal memory')

  return c.json({ memoryId: result.memoryId, existing: result.existing })
})
