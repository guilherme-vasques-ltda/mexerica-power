import { db } from '@/lib/db'

import {
  ELICITATION_TTL_MS,
  buildWaitForDecision,
  createMemoryElicitationStore,
  makeElicitationRecord,
  publishElicitationWake,
} from './elicitation-memory-store'

import type {
  ElicitationCardView,
  ElicitationDecision,
  ElicitationRecord,
  SanitizedFormField,
} from './types'
import type { Collection } from 'mongodb'

export { ELICITATION_TTL_MS, createMemoryElicitationStore }

export const MCP_ELICITATIONS_COLLECTION = 'mexerica_mcp_elicitations'

const mcpElicitations = (): Collection<ElicitationRecord> =>
  db().collection<ElicitationRecord>('mexerica_mcp_elicitations')

export async function setupMcpElicitationIndexes(): Promise<void> {
  await mcpElicitations().createIndex(
    { expiresAt: 1 },
    { name: 'mexerica_mcp_elicitations_ttl', expireAfterSeconds: 0 },
  )
  await mcpElicitations().createIndex(
    { teamId: 1, sessionId: 1, status: 1, createdAt: 1 },
    { name: 'mexerica_mcp_elicitations_session_status' },
  )
  await mcpElicitations().createIndex(
    { teamId: 1, sessionId: 1, serverId: 1, remoteElicitationId: 1 },
    { name: 'mexerica_mcp_elicitations_remote_id', sparse: true },
  )
}

export const eraseMcpElicitationsForTeam = (teamId: string) =>
  mcpElicitations().deleteMany({ teamId })

export const eraseMcpElicitationsForAccount = (userId: string) =>
  mcpElicitations().deleteMany({
    $or: [{ actorUserId: userId }, { conversationOwnerUserId: userId }],
  })

export type NewElicitationInput = {
  teamId: string
  sessionId: string
  actorUserId: string
  conversationOwnerUserId: string
  serverId: string
  serverName: string
  toolName?: string
  mode: 'form' | 'url'
  message: string
  fields?: SanitizedFormField[]
  url?: string
  host?: string
  remoteElicitationId?: string
  ttlMs?: number
}

export type DecideOutcome =
  | { ok: true; record: ElicitationRecord }
  | {
      ok: false
      code: 'not_found' | 'already_decided' | 'expired' | 'revision_mismatch' | 'forbidden'
      record?: ElicitationRecord
    }

export type ElicitationStore = {
  create: (input: NewElicitationInput, now?: number) => Promise<ElicitationRecord>
  get: (teamId: string, sessionId: string, id: string) => Promise<ElicitationRecord | null>
  listPending: (
    teamId: string,
    sessionId: string,
    actorUserId: string,
    now?: number,
  ) => Promise<ElicitationRecord[]>
  decide: (params: {
    teamId: string
    sessionId: string
    id: string
    actorUserId: string
    action: 'accept' | 'decline'
    content?: Record<string, unknown>
    revision?: number
    now?: number
  }) => Promise<DecideOutcome>
  completeRemote: (params: {
    teamId: string
    sessionId: string
    serverId: string
    remoteElicitationId: string
    now?: number
  }) => Promise<ElicitationRecord | null>
  cancel: (params: {
    teamId: string
    sessionId: string
    id: string
    now?: number
  }) => Promise<ElicitationRecord | null>
  waitForDecision: (params: {
    teamId: string
    sessionId: string
    id: string
    signal: AbortSignal
    pollMs?: number
  }) => Promise<ElicitationDecision>
}

export function toElicitationCardView(record: ElicitationRecord): ElicitationCardView {
  const base = {
    id: record._id,
    version: 1 as const,
    serverId: record.serverId,
    serverName: record.serverName,
    ...(record.toolName ? { toolName: record.toolName } : {}),
    message: record.message,
    revision: record.revision,
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt.toISOString(),
  }

  if (record.mode === 'url') {
    return {
      ...base,
      mode: 'url',
      url: record.url ?? '',
      host: record.host ?? '',
      ...(record.remoteElicitationId ? { remoteElicitationId: record.remoteElicitationId } : {}),
    }
  }

  return {
    ...base,
    mode: 'form',
    fields: record.fields ?? [],
  }
}

export function createMongoElicitationStore(): ElicitationStore {
  const get: ElicitationStore['get'] = async (teamId, sessionId, id) =>
    await mcpElicitations().findOne({ _id: id, teamId, sessionId })

  const cancel: ElicitationStore['cancel'] = async ({
    teamId,
    sessionId,
    id,
    now = Date.now(),
  }) => {
    const updated = await mcpElicitations().findOneAndUpdate(
      { _id: id, teamId, sessionId, status: 'pending' },
      {
        $set: { status: 'cancelled', action: 'cancel', decidedAt: new Date(now) },
        $inc: { revision: 1 },
      },
      { returnDocument: 'after' },
    )

    if (updated) void publishElicitationWake(id)

    return updated
  }

  return {
    async create(input, now = Date.now()) {
      const doc = makeElicitationRecord(input, now)

      await mcpElicitations().insertOne(doc)

      return doc
    },
    get,
    async listPending(teamId, sessionId, actorUserId, now = Date.now()) {
      return await mcpElicitations()
        .find({
          teamId,
          sessionId,
          actorUserId,
          status: 'pending',
          expiresAt: { $gt: new Date(now) },
        })
        .sort({ createdAt: 1 })
        .limit(20)
        .toArray()
    },
    async decide({
      teamId,
      sessionId,
      id,
      actorUserId,
      action,
      content,
      revision,
      now = Date.now(),
    }) {
      const existing = await get(teamId, sessionId, id)

      if (!existing) return { ok: false, code: 'not_found' }
      if (existing.actorUserId !== actorUserId) return { ok: false, code: 'forbidden' }
      if (existing.status !== 'pending')
        return { ok: false, code: 'already_decided', record: existing }
      if (existing.expiresAt.getTime() <= now) {
        await mcpElicitations().updateOne(
          { _id: id, status: 'pending' },
          {
            $set: { status: 'expired', action: 'cancel', decidedAt: new Date(now) },
            $inc: { revision: 1 },
          },
        )
        void publishElicitationWake(id)

        return { ok: false, code: 'expired' }
      }
      if (revision !== undefined && existing.revision !== revision) {
        return { ok: false, code: 'revision_mismatch', record: existing }
      }
      const nextStatus = action === 'accept' ? 'accepted' : 'declined'
      const updated = await mcpElicitations().findOneAndUpdate(
        { _id: id, teamId, sessionId, actorUserId, status: 'pending', revision: existing.revision },
        {
          $set: {
            status: nextStatus,
            action,
            decidedAt: new Date(now),
            ...(action === 'accept' && content ? { content } : {}),
          },
          $inc: { revision: 1 },
        },
        { returnDocument: 'after' },
      )

      if (!updated) return { ok: false, code: 'revision_mismatch' }
      void publishElicitationWake(id)

      return { ok: true, record: updated }
    },
    async completeRemote({ teamId, sessionId, serverId, remoteElicitationId, now = Date.now() }) {
      const updated = await mcpElicitations().findOneAndUpdate(
        { teamId, sessionId, serverId, remoteElicitationId, mode: 'url', status: 'pending' },
        {
          $set: {
            status: 'accepted',
            action: 'accept',
            completedByServer: true,
            decidedAt: new Date(now),
          },
          $inc: { revision: 1 },
        },
        { returnDocument: 'after' },
      )

      if (updated) void publishElicitationWake(updated._id)

      return updated
    },
    cancel,
    waitForDecision: buildWaitForDecision(get, cancel, true),
  }
}

export const defaultElicitationStore = createMongoElicitationStore()
