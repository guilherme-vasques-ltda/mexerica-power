import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'
import { wasDeletedWithBot } from '@/mexerica/bot-deletion/store'

import { voiceOriginOf } from './voice-mark'

import type { Sent, VoiceCall } from './chat'

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const MAX_VISIBLE_REQUESTS = 30

type Scope = Pick<VoiceCall, 'userId' | 'teamId' | 'sessionId' | 'projectId'>
type State = 'pending' | 'queued' | 'received' | 'failed' | 'unconfirmed'
type CallRequest = {
  _id: string
  callId: string
  userId: string
  teamId: string | null
  sessionId: string
  projectId: string | null
  streamId: string
  preview: string
  createdAt: Date
  expiresAt: Date
  state: State
}

export const voiceRequests = () => db().collection<CallRequest>('mexerica_voice_requests')
export const setUpVoiceRequestIndexes = () =>
  Promise.all([
    voiceRequests().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    voiceRequests().createIndex({ userId: 1, teamId: 1, sessionId: 1, createdAt: -1, _id: -1 }),
  ])

const scopeOf = ({ userId, teamId, sessionId, projectId }: Scope) => ({
  userId,
  teamId: teamId ?? null,
  sessionId,
  projectId: projectId ?? null,
})

/** Record only a request being handed to the Agent. There is no record of the rest of the call. */
export async function handOverVoiceRequest(
  call: VoiceCall,
  text: string,
  send: (id: string, streamId: string) => Promise<Sent | null>,
): Promise<Sent | null> {
  const id = randomUUID()
  const streamId = randomUUID()

  if (!call.id) return send(id, streamId)
  const createdAt = new Date()
  const doc = {
    _id: id,
    ...scopeOf(call),
    callId: call.id,
    streamId,
    preview: text.slice(0, 320),
    state: 'pending' as const,
    createdAt,
    expiresAt: new Date(createdAt.getTime() + RETENTION_MS),
  }

  try {
    await voiceRequests().insertOne(doc)
  } catch {
    return send(id, streamId)
  }
  if (await wasDeletedWithBot(call.sessionId).catch(() => false)) {
    await voiceRequests()
      .deleteOne({ _id: id })
      .catch(() => undefined)

    return null
  }
  await keepRecentRequests(doc).catch(() => undefined)
  const setState = (state: State) => voiceRequests().updateOne({ _id: id }, { $set: { state } })
  let answer: Sent | null

  try {
    answer = await send(id, streamId)
  } catch (error) {
    // Without an answer the write might have reached the Agent. The transcript settles it if it did.
    await setState('unconfirmed').catch(() => undefined)
    throw error
  }
  await setState(!answer || answer.closed ? 'failed' : answer.queued ? 'queued' : 'received').catch(
    () => undefined,
  )

  return answer
}

async function keepRecentRequests({ userId, sessionId, teamId }: CallRequest) {
  const old = await voiceRequests()
    .find({ userId, sessionId, teamId })
    .sort({ createdAt: -1, _id: -1 })
    .skip(MAX_VISIBLE_REQUESTS)
    .project<{ _id: string }>({ _id: 1 })
    .toArray()

  if (old.length) await voiceRequests().deleteMany({ _id: { $in: old.map(({ _id }) => _id) } })
}

export async function readVoiceRequests(scope: Scope, now: Date) {
  const conversation = await agentConversations().findOne(
    {
      sessionId: scope.sessionId,
      userId: scope.userId,
      teamId: scope.teamId ?? { $exists: false },
      mexericaProjectId: scope.projectId ?? { $exists: false },
    },
    { projection: { moderatedMessageIds: 1 } },
  )

  if (!conversation) return []
  const excluded = conversation.moderatedMessageIds ?? []
  const rows = await voiceRequests()
    .find({ ...scopeOf(scope), _id: { $nin: excluded }, expiresAt: { $gt: now } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(MAX_VISIBLE_REQUESTS)
    .toArray()

  if (!rows.length) return []
  const transcript = await agentMessages()
    .find({
      sessionId: scope.sessionId,
      userId: scope.userId,
      messageId: { $in: rows.flatMap(({ _id, streamId }) => [_id, streamId]) },
    })
    .project({ _id: 0, messageId: 1, role: 1, parts: 1, moderationRemovedAt: 1 })
    .toArray()
  const byId = new Map(transcript.map((message) => [message.messageId, message]))

  return rows
    .filter(({ _id }) => !byId.get(_id)?.moderationRemovedAt)
    .map((row) => {
      const accepted = byId.get(row._id)?.role === 'user'
      const response = byId.get(row.streamId)
      const answer =
        accepted &&
        response?.role === 'assistant' &&
        !response.moderationRemovedAt &&
        !excluded.includes(row.streamId)
          ? visibleText(response.parts ?? [])
              .trim()
              .slice(0, 4_000)
          : undefined
      const result = answer ? row.streamId : undefined
      const stored =
        row.state === 'pending' && now.getTime() - row.createdAt.getTime() > 120_000
          ? 'unconfirmed'
          : row.state
      const state = result ? 'result' : accepted ? 'received' : stored

      return {
        id: row._id,
        callId: row.callId,
        at: row.createdAt.toISOString(),
        preview: row.preview,
        state,
        ...(result && { messageId: result, answer }),
        ...(!result && accepted && { messageId: row._id }),
      }
    })
}

export const removeVoiceRequests = ({ userId, sessionId, teamId }: Scope) =>
  voiceRequests().deleteMany({ userId, sessionId, teamId: teamId ?? null })

const visibleText = (parts: unknown[]) =>
  parts
    .flatMap((part) => {
      const item = part as { type?: unknown; text?: unknown } | null | undefined

      return item?.type === 'text' && typeof item.text === 'string' ? [item.text] : []
    })
    .join('')

export const eraseVoiceRequestPreviews = (userId: string, sessionId: string, ids: string[]) =>
  voiceRequests().deleteMany({ userId, sessionId, _id: { $in: ids } })

export async function eraseCancelledVoiceRequest(
  userId: string,
  sessionId: string,
  id: string,
  metadata: unknown,
) {
  if (!voiceOriginOf(metadata)) return
  try {
    await eraseVoiceRequestPreviews(userId, sessionId, [id])
  } catch {
    logEvent('warn', 'mexerica.voice.cancelled_receipt_cleanup_failed')
  }
}

export const queueVoiceRequestsAgain = (userId: string, sessionId: string, ids: string[]) =>
  voiceRequests().updateMany(
    { userId, sessionId, _id: { $in: ids } },
    { $set: { state: 'queued' } },
  )
