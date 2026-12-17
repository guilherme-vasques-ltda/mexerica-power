import { agentConversations } from '@/lib/agent/db/shared'

import { binding, subtract, unavailable, validLimit } from './consultation'
import { ENGINE } from './report'

import type { Limit, Receipt, RequestState, Turn } from './consultation'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Collection, Filter } from 'mongodb'

type Row = AgentConversation & { mexericaEngineRequest?: RequestState }
const rows = () => agentConversations() as Collection<Row>
const field = 'mexericaEngineRequest'

function live(turn: Turn): Filter<Row> {
  return {
    userId: turn.userId,
    teamId: turn.teamId,
    sessionId: turn.sessionId,
    runtimeId: turn.runtimeId,
    agentRuntime: ENGINE,
    archivedAt: { $exists: false },
    kind: { $ne: 'channel' },
    public: { $ne: true },
    avatar: { $type: 'string' },
    generalAccess: 'none',
    'participantIds.0': { $exists: false },
    'managerIds.0': { $exists: false },
    workspace: { $exists: false },
    'claudeCodePreviewContext.activeTurnKey': turn.turnId,
    'claudeCodePreviewContext.ownerRequestId': turn.requestId,
    'claudeCodePreviewContext.activeTurnOrigin': 'user',
    'claudeCodePreviewContext.activeScheduledTriggerId': { $exists: false },
    $expr: { $lt: ['$$NOW', new Date(turn.deadline)] },
  }
}

function bound(turn: Turn) {
  return {
    userId: turn.userId,
    teamId: turn.teamId,
    sessionId: turn.sessionId,
    'mexericaEngineRequest.binding': binding(turn),
  }
}

function active(turn: Turn): Filter<Row> {
  return {
    ...live(turn),
    ...bound(turn),
    'mexericaEngineRequest.revoked': { $exists: false },
    'mexericaEngineRequest.disputed': { $exists: false },
  }
}

export async function openRequest(turn: Turn, budget: Limit, parent: Limit) {
  if (
    !turn.connectionRevision ||
    !Number.isSafeInteger(turn.generation) ||
    turn.generation < 1 ||
    !Number.isSafeInteger(turn.deadline) ||
    turn.deadline <= Date.now()
  )
    throw unavailable()
  const state: RequestState = {
    binding: binding(turn),
    parent,
    remaining: subtract(budget, parent),
  }
  const result = await rows().updateOne(
    {
      ...live(turn),
      $or: [
        { [field]: { $exists: false } },
        {
          'mexericaEngineRequest.closedTurn': { $exists: true, $ne: turn.turnId },
          'mexericaEngineRequest.parentReceipt': { $exists: true },
          'mexericaEngineRequest.disputed': { $exists: false },
          $or: [
            { 'mexericaEngineRequest.consultation': { $exists: false } },
            { 'mexericaEngineRequest.receipt': { $exists: true } },
          ],
        },
      ],
    },
    { $set: { [field]: state } },
  )

  if (!result.matchedCount) throw unavailable()
}

export async function currentRequest(turn: Turn) {
  const row = await rows().findOne(active(turn), { projection: { [field]: 1 } })

  return row?.mexericaEngineRequest
}

export async function reserveConsultation(turn: Turn, limit: Limit) {
  if (!validLimit(limit)) throw unavailable()
  const row = await rows().findOneAndUpdate(
    {
      ...active(turn),
      'mexericaEngineRequest.item': { $exists: false },
      'mexericaEngineRequest.remaining.units': { $gte: limit.units },
      'mexericaEngineRequest.remaining.tokens': { $gte: limit.tokens },
    },
    {
      $inc: {
        'mexericaEngineRequest.remaining.units': -limit.units,
        'mexericaEngineRequest.remaining.tokens': -limit.tokens,
      },
      $set: {
        'mexericaEngineRequest.consultation': limit,
        'mexericaEngineRequest.item': { status: 'running', startedAt: new Date().toISOString() },
      },
    },
    { returnDocument: 'after', projection: { [field]: 1 } },
  )

  if (!row?.mexericaEngineRequest) throw unavailable()

  return row.mexericaEngineRequest
}

export async function reconcile(turn: Turn, kind: 'parent' | 'consultation', receipt: Receipt) {
  const row = await rows().findOne(bound(turn), { projection: { [field]: 1 } })
  const hold = row?.mexericaEngineRequest?.[kind]
  const path =
    kind === 'parent' ? 'mexericaEngineRequest.parentReceipt' : 'mexericaEngineRequest.receipt'

  if (!hold || receipt.operation !== `${binding(turn)}:${kind}`) throw unavailable()
  const valid =
    validLimit(receipt, 0) && receipt.units <= hold.units && receipt.tokens <= hold.tokens
  const result = await rows().updateOne(
    { ...bound(turn), [path]: { $exists: false } },
    valid
      ? {
          $set: {
            [path]: { units: receipt.units, tokens: receipt.tokens, operation: receipt.operation },
          },
          $inc: {
            'mexericaEngineRequest.remaining.units': hold.units - receipt.units,
            'mexericaEngineRequest.remaining.tokens': hold.tokens - receipt.tokens,
          },
        }
      : { $set: { 'mexericaEngineRequest.disputed': true } },
  )

  if (!valid || !result.matchedCount) throw unavailable()
}

export async function finish(
  turn: Turn,
  status: 'stopped' | 'failed' | 'completed',
  result?: string,
) {
  const row = await rows().findOneAndUpdate(
    {
      ...active(turn),
      'mexericaEngineRequest.item.status': 'running',
      ...(status === 'completed' && { 'mexericaEngineRequest.receipt': { $exists: true } }),
    },
    {
      $set: {
        'mexericaEngineRequest.item.status': status,
        'mexericaEngineRequest.item.finishedAt': new Date().toISOString(),
        ...(status === 'completed' &&
          result && {
            'mexericaEngineRequest.item.result': result,
            'mexericaEngineRequest.readExternal': true,
          }),
      },
    },
    { returnDocument: 'after', projection: { [field]: 1 } },
  )

  if (!row?.mexericaEngineRequest) throw unavailable()

  return row.mexericaEngineRequest
}

export async function takeConsultation(turn: Turn) {
  const row = await rows().findOneAndUpdate(
    {
      ...active(turn),
      'mexericaEngineRequest.item.status': 'completed',
      'mexericaEngineRequest.readExternal': true,
      'mexericaEngineRequest.consumed': { $exists: false },
    },
    { $set: { 'mexericaEngineRequest.consumed': true } },
    { projection: { [field]: 1 } },
  )
  const text = row?.mexericaEngineRequest?.item?.result

  return text ? { role: 'agent', readExternal: true, text } : null
}

export async function revokeRequest(turn: Turn) {
  await rows().updateOne(bound(turn), {
    $set: {
      'mexericaEngineRequest.revoked': true,
      'mexericaEngineRequest.closedTurn': turn.turnId,
    },
  })
}
