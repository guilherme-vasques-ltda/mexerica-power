// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { getReadableConversation } from '@/lib/agent/db'
import { wakeWhereReplyFailed } from '@/lib/agent/deliver-waiting-answers'
import { conversationSettingsHistoryResponseSchema } from '@/lib/api/conversation-settings'
import { conversationSessionConfig } from '@/lib/claude-code-preview/session-config'
import { AppError } from '@/lib/errors'
import { requestClient } from '@/lib/request-origin'
import { assertModel, limitedOptions } from '@/mexerica/ios-model-limits/guard'
import { introduceOnceChosen } from '@/mexerica/model-config/introduce-once-chosen'
import { pickSessionConfig } from '@/mexerica/model-config/late-pick'
import { savedConfigView } from '@/mexerica/model-config/saved-config'

import { buildConversationOwnerMap } from './conversation-view'
import { serializeSettingsHistory, settingsAgents, settingsUserIds } from './settings-history-view'
import {
  assertConversationWritable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from './team-scope'

import type { AuthVariables } from '@/middleware/auth'

export const sessionConfigRoutes = new Hono<{ Variables: AuthVariables }>()

sessionConfigRoutes.get('/conversations/:sessionId/model-config', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
  const conversation = await getReadableConversation(
    c.req.param('sessionId'),
    c.get('userId'),
    teamId,
  )

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')

  return c.json(
    await limitedOptions(
      c,
      await savedConfigView(
        conversation,
        await conversationSessionConfig(
          conversation,
          undefined,
          c.get('userId'),
          undefined,
          c.req.query('writing') === '1',
        ),
      ),
    ),
  )
})

sessionConfigRoutes.patch('/conversations/:sessionId/model-config', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
  const conversation = await assertConversationWritable(
    c.req.param('sessionId'),
    c.get('userId'),
    teamId,
  )

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  const body: unknown = await c.req.json()

  if (
    !body ||
    typeof body !== 'object' ||
    !('configId' in body) ||
    !('value' in body) ||
    typeof body.configId !== 'string' ||
    typeof body.value !== 'string' ||
    body.configId.length > 200 ||
    body.value.length > 500
  ) {
    throw new AppError(400, 'invalid_request', 'configId and value must be strings')
  }

  await assertModel(c, body.value)

  // Runtime admission orders configuration writes against prompts. A request
  // still preparing its context has not entered the runtime; a setting applied
  // then is valid for that next prompt. Redis stream ownership is not execution
  // state and may outlive runtime completion, so it cannot veto this action.
  const state = await pickSessionConfig(
    conversation,
    { configId: body.configId, value: body.value },
    {
      actorId: c.get('userId'),
      via: 'picker',
      client: requestClient((name) => c.req.header(name)),
    },
  )

  if (body.configId === 'model') {
    // The introduction that waited for a model starts now; the answer does not wait for it.
    void introduceOnceChosen(conversation.sessionId, c.get('userId'))
    // Another model may take what this one refused: chats still without a reply are tried again.
    void wakeWhereReplyFailed(conversation.sessionId)
  }

  return c.json(await limitedOptions(c, state))
})

sessionConfigRoutes.get('/conversations/:sessionId/settings-history', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
  const conversation = await getReadableConversation(
    c.req.param('sessionId'),
    c.get('userId'),
    teamId,
  )

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  const legacyActors = (conversation.timelineEvents ?? []).flatMap((event) =>
    event.kind === 'runtime_moved' ? [event.actorId] : [],
  )
  const lookup = {
    owners: await buildConversationOwnerMap(teamId, [
      ...settingsUserIds(conversation.settingsHistory),
      ...legacyActors,
    ]),
    agents: await settingsAgents(conversation.settingsHistory),
  }

  return c.json(
    conversationSettingsHistoryResponseSchema.parse({
      changes: serializeSettingsHistory(conversation, lookup),
    }),
  )
})
