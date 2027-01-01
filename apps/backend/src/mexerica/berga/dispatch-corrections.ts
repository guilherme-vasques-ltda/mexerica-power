// Only the owner can share an exact excerpt from a private step with the Berga that requested it.
import { createHash } from 'node:crypto'

import { config } from '@/config'
import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'

import { externalLinks, internal } from '../internal-audience'
import { sameBoundary } from '../reserved-bots/boundary'

import { isVerifiedOwnerHumanMessage } from './autopilot-excerpt'
import { liveOrigin } from './dispatch-deliver'
import { bergaRequests } from './dispatch-store'
import { messageText } from './history-parts'
import { isBerga } from './marker'

import type { BergaRequestDoc, BergaScope, StoredStep } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db'
import type { UIMessage } from 'ai'

export const CORRECTION_MAX_CHARS = 600
const MAX_CORRECTIONS = 30
const CORRECTION_WINDOW_MS = 30 * 86_400_000

export const correctionCutoff = (now: Date) => new Date(+now - CORRECTION_WINDOW_MS)

export type Correction = {
  id: string
  step: number
  messageId: string
  excerpt: string
  confirmedAt: Date
  replaces?: string
  consumedAt?: Date
  claim?: { id: string; streamId: string; until: Date }
}

type Confirm = {
  messageId: string
  excerpt: string
  originSessionId: string
  replaces?: string
}

function privateRoom(room: AgentConversation, doc: BergaRequestDoc, links: Set<string>) {
  return (
    room.userId === doc.userId &&
    internal({ ...room, metadata: undefined }, doc.teamId, links) &&
    generalAccessOf(room) === 'none' &&
    !room.kind &&
    !room.participantIds?.length &&
    !room.botTopicOf &&
    !room.originChannelIds?.length &&
    !isBot(room)
  )
}

export async function correctionOrigin(doc: BergaRequestDoc) {
  if (doc.originChannelId) return null
  const origin = await liveOrigin(doc)

  return isBerga(origin) &&
    origin &&
    privateRoom(origin, doc, await externalLinks([origin.sessionId]))
    ? origin
    : null
}

export async function correctionStep(doc: BergaRequestDoc, step: StoredStep) {
  if (!step.prepared) return null
  const room = await getConversationBySessionId(step.sessionId)

  if (
    room?.parentSessionId !== step.botId ||
    room.metadata?.source !== 'agent.thread' ||
    room.delegation?.requestId !== step.key ||
    !privateRoom(room, doc, await externalLinks([step.sessionId])) ||
    !(await sameBoundary(doc.originSessionId, step.sessionId, { reading: true }))
  )
    return null

  return room
}

export async function liveExcerpt(
  doc: BergaRequestDoc,
  step: StoredStep,
  messageId: string,
  excerpt: string,
): Promise<boolean> {
  const message = await agentMessages().findOne({
    sessionId: step.sessionId,
    userId: doc.userId,
    messageId,
    moderationRemovedAt: { $exists: false },
  })

  return (
    message !== null &&
    isVerifiedOwnerHumanMessage(message, doc.userId) &&
    message.parts.some((part) =>
      messageText({ id: messageId, role: 'user', parts: [part] } as UIMessage).includes(excerpt),
    )
  )
}

export const refusedCorrection = () =>
  new AppError(409, 'berga_correction_unavailable', 'This correction is no longer available.')

async function source(scope: BergaScope, sessionId: string) {
  if (!config.mexericaBergaCorrections) return null
  const doc = await bergaRequests().findOne({
    ...scope,
    originChannelId: { $exists: false },
    'steps.sessionId': sessionId,
  })
  const step = doc?.steps.find((candidate) => candidate.sessionId === sessionId)

  if (!doc || !step || !(await correctionStep(doc, step))) return null
  const origin = await correctionOrigin(doc)

  return origin ? { doc, step, origin } : null
}

export function currentCorrections(doc: BergaRequestDoc, now: Date) {
  const corrections = doc.corrections ?? []
  const replaced = new Set(corrections.flatMap(({ replaces }) => (replaces ? [replaces] : [])))
  const cutoff = correctionCutoff(now)

  return corrections.filter(({ id, confirmedAt }) => !replaced.has(id) && confirmedAt > cutoff)
}

export async function correctionDestination(scope: BergaScope, sessionId: string) {
  const place = await source(scope, sessionId)

  if (!place) return { available: false as const }
  const { doc, step, origin } = place
  const candidates = currentCorrections(doc, new Date()).filter(
    ({ step: index }) => index === step.index,
  )
  const stillReadable = await Promise.all(
    candidates.map(({ messageId, excerpt }) => liveExcerpt(doc, step, messageId, excerpt)),
  )

  return {
    available: true as const,
    originSessionId: origin.sessionId,
    title: doc.title,
    closed: doc.status !== 'running',
    previous: candidates
      .filter((_, index) => stillReadable[index])
      .map(({ id, excerpt }) => ({ id, excerpt })),
  }
}

export async function confirmCorrection(scope: BergaScope, sessionId: string, input: Confirm) {
  const place = await source(scope, sessionId)

  if (!place || place.origin.sessionId !== input.originSessionId) throw refusedCorrection()
  const { doc, step } = place
  const { messageId, excerpt, replaces } = input

  if (
    !excerpt.trim() ||
    excerpt.length > CORRECTION_MAX_CHARS ||
    !(await liveExcerpt(doc, step, messageId, excerpt))
  )
    throw refusedCorrection()
  const id = createHash('sha256')
    .update(JSON.stringify([messageId, step.key, excerpt, ...(replaces ? [replaces] : [])]))
    .digest('hex')
  const now = new Date()
  const filter = {
    _id: doc._id,
    ...scope,
    originSessionId: input.originSessionId,
    originChannelId: { $exists: false },
    [`steps.${step.index}.sessionId`]: sessionId,
  }
  const correction: Correction = {
    id,
    step: step.index,
    messageId,
    excerpt,
    confirmedAt: now,
    ...(replaces ? { replaces } : {}),
  }

  const saved = await bergaRequests().updateOne(
    {
      ...filter,
      'corrections.id': { $ne: id },
      [`corrections.${MAX_CORRECTIONS - 1}`]: { $exists: false },
      ...(replaces
        ? {
            corrections: {
              $elemMatch: {
                id: replaces,
                step: step.index,
                confirmedAt: { $gt: correctionCutoff(now) },
              },
            },
            'corrections.replaces': { $ne: replaces },
          }
        : {}),
    },
    { $push: { corrections: correction } },
  )

  const repeated = { ...filter, 'corrections.id': id, 'corrections.replaces': { $ne: id } }

  if (!saved.modifiedCount && !(await bergaRequests().findOne(repeated))) throw refusedCorrection()

  return { ok: true as const }
}
