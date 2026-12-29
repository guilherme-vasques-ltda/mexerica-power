import { randomUUID } from 'node:crypto'

import { isBot } from '@/lib/agent/db/access'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'
import { sameBoundary } from '@/mexerica/reserved-bots/boundary'
import { stopPointsNow } from '@/mexerica/stop-points/job'

import { authorizeHandoff, freshHandoff, noteHandoff } from './autonomy-handoff'
import { berga } from './hooks'
import {
  buildLoopControlAction,
  fulfillLoopControl,
  partitionTowerProposals,
} from './proposal-loop-control'
import {
  assertBotProposalAllowed,
  card,
  proposalIdFor,
  proposals,
  sanitizeAction,
  withTurnLock,
} from './proposal-store'

import type { Action, LoopControlOperation, Proposal, Receipt, Scope } from './proposal-store'
import type { RequestSource } from './request-source'
import type { ThreadActor } from '@/lib/agent/thread-bridge'

export { MAX_BOT_PROPOSALS_PER_TURN } from './proposal-store'
export const listTowerProposals = async (scope: Scope) =>
  partitionTowerProposals(await listBergaProposals(scope))

export async function proposeBergaLoopControl(
  actor: ThreadActor & { originChannelId?: string; ownerRequestId?: string },
  turnKey: string,
  input: { operation: LoopControlOperation; loopId: string },
) {
  return proposeBerga(
    actor,
    turnKey,
    await buildLoopControlAction({ userId: actor.userId, teamId: actor.teamId }, input),
  )
}

async function target(scope: Scope & { sessionId: string }, sessionId: string) {
  const row = await agentConversations().findOne({
    sessionId,
    userId: scope.userId,
    teamId: scope.teamId,
    archivedAt: { $exists: false },
    external: { $exists: false },
  })

  if (
    !row ||
    !isBot(row) ||
    row.parentSessionId ||
    !(await sameBoundary(scope.sessionId, row.sessionId))
  ) {
    throw new AppError(409, 'berga_bot_unavailable', 'Choose one of your available bots.')
  }

  return row.title
}

export async function proposeBerga(
  actor: ThreadActor & {
    originChannelId?: string
    ownerRequestId?: string
    requestSource?: RequestSource
  },
  turnKey: string,
  rawAction: Action,
) {
  const { userId, teamId, sessionId, locale } = actor
  const filter = { teamId, userId, originSessionId: sessionId }

  if (rawAction.kind === 'handoff' && sessionId === rawAction.botId) {
    throw new AppError(409, 'berga_self', 'Choose another bot.')
  }
  const action = sanitizeAction(rawAction)
  let name: string

  if (action.kind === 'bot') name = action.name
  else if (action.kind === 'loop_control') name = action.summary.reason
  else name = await target(actor, action.botId)
  const ownerEvent =
    action.kind === 'handoff' ? await freshHandoff(actor, turnKey).catch(() => null) : null
  const key: string | [string, string] =
    actor.originChannelId && ownerEvent ? ['post', ownerEvent] : turnKey
  const _id = proposalIdFor({ teamId, userId }, sessionId, key, action, name)
  const stopPoints = action.kind === 'handoff' ? await stopPointsNow(actor) : []
  const upsert = async () => {
    if (action.kind === 'bot') await assertBotProposalAllowed(filter, _id, turnKey)

    return proposals().findOneAndUpdate(
      { _id, ...filter },
      {
        $setOnInsert: {
          ...filter,
          turnKey,
          ...(ownerEvent ? { ownerEvent } : {}),
          ...(actor.requestSource ? { requestSource: actor.requestSource } : {}),
          ...(actor.originChannelId ? { originChannelId: actor.originChannelId } : {}),
          locale,
          action,
          name,
          newBotId: randomUUID(),
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 7 * 86400_000),
        },
        // Proposed again under other points, it keeps them all.
        ...(stopPoints.length ? { $addToSet: { stopPoints: { $each: stopPoints } } } : {}),
      },
      { upsert: true, returnDocument: 'after' },
    )
  }
  const proposal =
    action.kind === 'bot'
      ? await withTurnLock(`${teamId}:${userId}:${sessionId}:${turnKey}`, upsert)
      : await upsert()

  if (
    !proposal ||
    proposal.originChannelId !== actor.originChannelId ||
    JSON.stringify(proposal.action) !== JSON.stringify(action) ||
    proposal.expiresAt <= new Date()
  ) {
    throw new AppError(409, 'berga_proposal_conflict', 'Start a new turn for a different proposal.')
  }

  return resolveProposal(proposal, ownerEvent)
}

async function resolveProposal(proposal: Proposal, ownerEvent: string | null | undefined) {
  const { userId, teamId, _id } = proposal

  if (
    !proposal.decision &&
    ownerEvent &&
    ownerEvent === proposal.ownerEvent &&
    (await authorizeHandoff(proposal).catch(() => false))
  ) {
    // The usual proposal lease, owner checks, route and native dispatch are still mandatory.
    const receipt = await answer({ userId, teamId }, _id, true, true)

    return { ...card(proposal), decision: 'accept' as const, requestId: receipt.requestId }
  }

  return {
    ...card(proposal),
    decision: proposal.decision ?? 'pending',
    ...(proposal.result?.requestId ? { requestId: proposal.result.requestId } : {}),
  }
}

export async function listBergaProposals(scope: Scope) {
  const rows = await proposals()
    .find({
      ...scope,
      result: { $exists: false },
      expiresAt: { $gt: new Date() },
    })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  return rows.map(card)
}

async function fulfill({
  action,
  userId,
  teamId,
  originSessionId,
  originChannelId,
  requestSource,
  locale,
  _id,
  newBotId,
  name,
  stopPoints = [],
}: Proposal): Promise<Receipt> {
  const actor = {
    userId,
    teamId,
    sessionId: originSessionId,
    locale,
    originChannelId,
    requestSource,
  }

  if (action.kind === 'loop_control') {
    await fulfillLoopControl({ userId, teamId }, action)

    return {}
  }
  if (action.kind === 'handoff') {
    if ((await target(actor, action.botId)) !== name) {
      throw new AppError(409, 'berga_bot_changed', 'The bot changed. Ask for a new proposal.')
    }
    const { dispatchBerga } = berga()
    const { botId, title, prompt } = action
    const request = await dispatchBerga(actor, _id, [{ botId, title, prompt }], stopPoints)

    return { requestId: request.id }
  }
  // Recover a reply lost after the native insert without resetting later user edits.
  const existing = await agentConversations().findOne({ teamId, userId, sessionId: newBotId })

  if (!existing) {
    const { createBot } = await import('@/lib/agent/bots')

    await assertNoSecretInInstructions(action.role)

    await createBot(
      userId,
      teamId,
      false,
      {
        title: name,
        locale,
        source: { via: 'new_bot' },
        instructions: action.role,
        ...(action.avatar ? { avatar: action.avatar } : {}),
        // An omitted selection grants the owner's current and future connections.
        credentialAccess: noConversationCredentials(userId),
      },
      newBotId,
    )
  }

  return { sessionId: newBotId }
}

// Switching editors is neither approval nor rejection of an automated consultation.
// Grant the local composer to just one window. No draft text enters this request.
async function claimDraft(scope: Scope, id: string): Promise<Receipt> {
  const key = {
    ...scope,
    _id: id,
    'action.kind': 'handoff',
    decision: { $exists: false },
    result: { $exists: false },
  }
  const row = await proposals().findOne({ ...key, expiresAt: { $gt: new Date() } })
  if (
    !row ||
    row.action.kind !== 'handoff' ||
    (await target({ ...scope, sessionId: row.originSessionId }, row.action.botId)) !== row.name
  )
    throw new AppError(409, 'berga_bot_changed', 'The bot changed. Ask for a new proposal.')

  const claimed = await proposals().updateOne(
    { ...key, expiresAt: { $gt: new Date() }, createdAt: row.createdAt },
    { $set: { decision: 'draft', result: {} } },
  )
  if (!claimed.modifiedCount)
    throw new AppError(409, 'berga_proposal_answered', 'This proposal already has an answer.')

  return {}
}

export function answerBergaProposal(scope: Scope, id: string, accept: boolean | 'draft') {
  if (accept === 'draft') return claimDraft(scope, id)

  return answer(scope, id, accept, false)
}

async function answer(
  scope: Scope,
  id: string,
  accept: boolean,
  automatic: boolean,
): Promise<Receipt> {
  const now = new Date()
  const key = { ...scope, _id: id, expiresAt: { $gt: now } }
  const leaseUntil = new Date(now.getTime() + 120_000)
  const decision: 'accept' | 'decline' = accept ? 'accept' : 'decline'
  const claimed = await proposals().findOneAndUpdate(
    {
      ...key,
      result: { $exists: false },
      $or: [
        { decision: { $exists: false } },
        ...(accept && !automatic ? [{ decision, leaseUntil: { $lt: now } }] : []),
      ],
    },
    { $set: accept ? { decision, leaseUntil, automatic } : { decision, result: {} } },
    { returnDocument: 'after' },
  )

  if (!claimed) {
    const previous = await proposals().findOne(key)

    if (!previous) throw new AppError(404, 'berga_proposal_missing', 'Proposal unavailable.')
    if (previous.result && previous.decision === decision) return previous.result
    throw new AppError(409, 'berga_proposal_answered', 'This proposal already has an answer.')
  }
  if (!accept) {
    await noteHandoff(claimed, false)

    return {}
  }
  try {
    const result = await fulfill(claimed)

    await proposals().updateOne({ ...scope, _id: id, leaseUntil }, { $set: { result } })

    await noteHandoff(claimed, true, result.requestId)

    return result
  } catch (error) {
    const stale = error instanceof AppError && error.code === 'berga_target_changed'

    await proposals().updateOne(
      { ...scope, _id: id, leaseUntil },
      stale
        ? {
            $set: { decision: 'decline', result: {} },
            $unset: { leaseUntil: '', automatic: '' },
          }
        : { $unset: { decision: '', leaseUntil: '', automatic: '' } },
    )
    throw error
  }
}
