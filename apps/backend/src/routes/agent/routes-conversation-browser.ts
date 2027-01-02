// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { agent } from './router'
import {
  assertConversationSendable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from './team-scope'

import { wakeOnHandBack } from '@/lib/agent/browser-hand-back'
import { AppError } from '@/lib/errors'
import { rejectManagedControl } from '@/mexerica/managed-browser/policy'

const handBackBody = z.union([
  z.object({ tab: z.number().int().positive() }).strict(),
  z.object({ surface: z.literal('chrome'), tab: z.guid() }).strict(),
])

/** A person left or closed a browser tab the agent showed them: the agent is woken to carry on. */
agent.post('/conversations/:sessionId/browser/hand-back', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await assertConversationSendable(
    c.req.param('sessionId'),
    c.get('userId'),
    teamId,
  )

  if (!conversation?.teamId) throw new AppError(404, 'not_found', 'Conversation not found')
  await rejectManagedControl(conversation.runtimeId)
  const body = handBackBody.safeParse(await c.req.json().catch(() => null))

  if (!body.success) throw new AppError(400, 'invalid_request', 'A hand-back needs the tab id')
  await wakeOnHandBack(conversation, conversation.teamId, body.data.tab, c.get('userId'))

  return c.json({ ok: true })
})
