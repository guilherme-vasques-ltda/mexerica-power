import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getConversationMessages, getReadableConversation } from '@/lib/agent/db'
import { withCurrentAgentNames } from '@/lib/agent/sender-names'
import { AppError } from '@/lib/errors'
import { withoutPersonalRecallNotice } from '@/mexerica/memory-control/recall-notice'
import { personOnly } from '@/mexerica/bot-storage/http'
import { workImageAlbum } from '@/mexerica/work-images/album'

import { serializeMessageDoc } from './errors'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

// Page backwards through transcript messages before the absolute `before`
// index; `firstIndex` becomes the cursor until it reaches zero.
agent.get('/conversations/:sessionId/messages', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const before = Number.parseInt(c.req.query('before') ?? '', 10)

  if (!Number.isInteger(before) || before < 1) {
    throw new AppError(400, 'invalid_request', 'before must be a positive integer')
  }
  const limitRaw = c.req.query('limit')
  const limit = limitRaw !== undefined ? Number.parseInt(limitRaw, 10) : 100

  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw new AppError(400, 'invalid_request', 'limit must be an integer between 1 and 1000')
  }
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation) {
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
  const messages = await getConversationMessages(sessionId, conversation.userId, {
    beforeIndex: before,
    tail: limit,
  })

  const visible =
    userId === conversation.userId ? messages : messages.map(withoutPersonalRecallNotice)

  return c.json({
    messages: (await withCurrentAgentNames(visible, teamId)).map(serializeMessageDoc),
    firstIndex: messages[0]?.index ?? 0,
  })
})

agent.get('/conversations/:sessionId/work-images', async (c) => {
  personOnly(c)
  if (!config.mexericaWorkImages)
    throw new AppError(404, 'not_found', 'Work image album unavailable')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(404, 'not_found', 'Work not found')
  const raw = c.req.query('before')
  const parts = raw?.match(/^(\d{13})\.([a-f0-9]{24})$/u)

  if (raw !== undefined && !parts)
    throw new AppError(400, 'invalid_request', 'Invalid album cursor')
  const cursor = parts ? { at: new Date(Number(parts[1])), id: new ObjectId(parts[2]) } : undefined

  c.header('Cache-Control', 'private, no-store')

  return c.json(await workImageAlbum(teamId, c.get('userId'), c.req.param('sessionId'), cursor))
})
