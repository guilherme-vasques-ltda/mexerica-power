import { randomUUID } from 'node:crypto'

import { getSubscriber, redisEnabled, withRedis } from '@/lib/redis'

import type { ElicitationStore, NewElicitationInput } from './elicitation-store'
import type { ElicitationDecision, ElicitationRecord } from './types'

export const ELICITATION_TTL_MS = 5 * 60 * 1000

const localWaiters = new Map<string, Set<() => void>>()
const wakeChannel = (id: string) => `atlas:mcp-elicitation:${id}`

export function notifyElicitationWaiters(id: string): void {
  const listeners = localWaiters.get(id)

  if (!listeners) return
  for (const fn of listeners) fn()
}

export async function publishElicitationWake(id: string): Promise<void> {
  notifyElicitationWaiters(id)
  if (!redisEnabled()) return
  await withRedis((client) => client.publish(wakeChannel(id), '1')).catch(() => undefined)
}

function subscribeWaiter(id: string, fn: () => void): () => void {
  let set = localWaiters.get(id)

  if (!set) {
    set = new Set()
    localWaiters.set(id, set)
  }
  set.add(fn)

  return () => {
    const current = localWaiters.get(id)

    if (!current) return
    current.delete(fn)
    if (current.size === 0) localWaiters.delete(id)
  }
}

export function makeElicitationRecord(
  input: NewElicitationInput,
  nowMs: number,
): ElicitationRecord {
  return {
    _id: randomUUID(),
    version: 1,
    teamId: input.teamId,
    sessionId: input.sessionId,
    actorUserId: input.actorUserId,
    conversationOwnerUserId: input.conversationOwnerUserId,
    serverId: input.serverId,
    serverName: input.serverName,
    ...(input.toolName ? { toolName: input.toolName } : {}),
    mode: input.mode,
    message: input.message,
    ...(input.fields ? { fields: input.fields } : {}),
    ...(input.url ? { url: input.url } : {}),
    ...(input.host ? { host: input.host } : {}),
    ...(input.remoteElicitationId ? { remoteElicitationId: input.remoteElicitationId } : {}),
    status: 'pending',
    revision: 1,
    createdAt: new Date(nowMs),
    expiresAt: new Date(nowMs + (input.ttlMs ?? ELICITATION_TTL_MS)),
  }
}

function decisionFromRecord(record: ElicitationRecord): ElicitationDecision | null {
  if (record.status === 'pending') return null
  if (record.status === 'accepted') {
    return {
      action: 'accept',
      ...(record.mode === 'form' && record.content ? { content: record.content } : {}),
      ...(record.completedByServer ? { completedByServer: true } : {}),
    }
  }
  if (record.status === 'declined') return { action: 'decline' }

  return { action: 'cancel' }
}

export function buildWaitForDecision(
  get: ElicitationStore['get'],
  cancel: ElicitationStore['cancel'],
  useRedis: boolean,
): ElicitationStore['waitForDecision'] {
  return async ({ teamId, sessionId, id, signal, pollMs = 1000 }) => {
    let unsubRedisOnce: (() => void) | undefined

    if (useRedis && redisEnabled()) {
      const sub = getSubscriber()
      const ch = wakeChannel(id)
      const onMsg = (incoming: string) => {
        if (incoming === ch) notifyElicitationWaiters(id)
      }

      sub.on('message', onMsg)
      void sub.subscribe(ch).catch(() => undefined)
      unsubRedisOnce = () => {
        sub.off('message', onMsg)
        void sub.unsubscribe(ch).catch(() => undefined)
      }
    }

    try {
      for (;;) {
        const current = await get(teamId, sessionId, id)

        if (!current) return { action: 'cancel' }
        const settled = decisionFromRecord(current)

        if (settled) return settled
        if (current.expiresAt.getTime() <= Date.now() || signal.aborted) {
          await cancel({ teamId, sessionId, id })

          return { action: 'cancel' }
        }
        await new Promise<void>((resolve) => {
          let done = false
          const finish = () => {
            if (done) return
            done = true
            clearTimeout(timer)
            unsubLocal()
            signal.removeEventListener('abort', finish)
            resolve()
          }
          const timer = setTimeout(finish, pollMs)
          const unsubLocal = subscribeWaiter(id, finish)

          signal.addEventListener('abort', finish, { once: true })
        })
      }
    } finally {
      unsubRedisOnce?.()
    }
  }
}

export function createMemoryElicitationStore(): ElicitationStore {
  const rows = new Map<string, ElicitationRecord>()
  const get: ElicitationStore['get'] = async (teamId, sessionId, id) => {
    const doc = rows.get(id)

    return doc && doc.teamId === teamId && doc.sessionId === sessionId ? doc : null
  }
  const cancel: ElicitationStore['cancel'] = async ({
    teamId,
    sessionId,
    id,
    now = Date.now(),
  }) => {
    const doc = await get(teamId, sessionId, id)

    if (!doc || doc.status !== 'pending') return null
    const next: ElicitationRecord = {
      ...doc,
      status: 'cancelled',
      action: 'cancel',
      decidedAt: new Date(now),
      revision: doc.revision + 1,
    }

    rows.set(id, next)
    notifyElicitationWaiters(id)

    return next
  }

  return {
    async create(input, now = Date.now()) {
      const doc = makeElicitationRecord(input, now)

      rows.set(doc._id, doc)

      return doc
    },
    get,
    async listPending(teamId, sessionId, actorUserId, now = Date.now()) {
      return [...rows.values()]
        .filter(
          (doc) =>
            doc.teamId === teamId &&
            doc.sessionId === sessionId &&
            doc.actorUserId === actorUserId &&
            doc.status === 'pending' &&
            doc.expiresAt.getTime() > now,
        )
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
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
        rows.set(id, {
          ...existing,
          status: 'expired',
          action: 'cancel',
          decidedAt: new Date(now),
          revision: existing.revision + 1,
        })
        notifyElicitationWaiters(id)

        return { ok: false, code: 'expired' }
      }
      if (revision !== undefined && existing.revision !== revision) {
        return { ok: false, code: 'revision_mismatch', record: existing }
      }
      const updated: ElicitationRecord = {
        ...existing,
        status: action === 'accept' ? 'accepted' : 'declined',
        action,
        decidedAt: new Date(now),
        revision: existing.revision + 1,
        ...(action === 'accept' && content ? { content } : {}),
      }

      rows.set(id, updated)
      notifyElicitationWaiters(id)

      return { ok: true, record: updated }
    },
    async completeRemote({ teamId, sessionId, serverId, remoteElicitationId, now = Date.now() }) {
      for (const [id, doc] of rows.entries()) {
        if (
          doc.teamId === teamId &&
          doc.sessionId === sessionId &&
          doc.serverId === serverId &&
          doc.remoteElicitationId === remoteElicitationId &&
          doc.mode === 'url' &&
          doc.status === 'pending'
        ) {
          const updated: ElicitationRecord = {
            ...doc,
            status: 'accepted',
            action: 'accept',
            completedByServer: true,
            decidedAt: new Date(now),
            revision: doc.revision + 1,
          }

          rows.set(id, updated)
          notifyElicitationWaiters(id)

          return updated
        }
      }

      return null
    },
    cancel,
    waitForDecision: buildWaitForDecision(get, cancel, false),
  }
}
