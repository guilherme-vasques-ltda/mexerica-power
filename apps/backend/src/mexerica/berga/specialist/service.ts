import { getConversationBySessionId, upsertConversationShell } from '@/lib/agent/db'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { systemSender } from '@/lib/agent/message-system-sender'
import { currentPick } from '@/lib/agent/thread-runtime'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'

import { dispatchBerga } from '../dispatch'
import { assertMember } from '../dispatch-reads'

import { eligibleSpecialists, latestRequest, privateOrigin } from './eligibility'
import { matchSpecialist, safeExcerpt } from './match'
import { deliverOnce, digest, receipts, reserve, selectionId, suggestionChanged } from './store'

import type { Origin } from './eligibility'
import type { Action } from './store'
import type { BergaScope } from '../marker'
import type { AgentConversation } from '@/lib/agent/db'

type Choice = {
  id: string
  botId: string
  locale: string
} & ({ action: 'dismiss' } | { action: Action; reviewed: string })

async function suggestion(scope: BergaScope, origin: Origin, locale: string) {
  const request = await latestRequest(scope, origin)

  if (!request) return
  const id = selectionId(scope, origin.sessionId, request.messageId, request.text)
  const bots = await eligibleSpecialists(scope, origin, locale)
  const match = matchSpecialist(request.text, bots)

  if (!match) return
  const target = bots.find(({ botId }) => botId === match.bot.botId)

  if (target) return { id, text: request.text, reason: match.reason, target }
}

async function returnLink(scope: BergaScope, destinationId: string) {
  const receipt = await receipts().findOne({ ...scope, destinationId, done: true })

  if (!receipt) return
  const [origin, target, destination] = await Promise.all([
    privateOrigin(scope, receipt.sessionId),
    privateOrigin(scope, receipt.botId),
    getConversationBySessionId(destinationId),
  ])

  if (
    origin &&
    target &&
    destination?.teamId === scope.teamId &&
    destination.userId === scope.userId &&
    !destination.archivedAt &&
    destination.parentSessionId === receipt.botId &&
    destination.generalAccess === 'none' &&
    !destination.participantIds?.some((id) => id !== scope.userId)
  )
    return { sessionId: origin.sessionId, name: origin.bot.title }
}

export async function specialistView(scope: BergaScope, sessionId: string, locale: string) {
  await assertMember(scope)
  const origin = await privateOrigin(scope, sessionId)

  if (!origin) return { origin: await returnLink(scope, sessionId) }
  const request = await latestRequest(scope, origin)

  if (!request) return {}
  const receipt = await receipts().findOne({
    ...scope,
    _id: selectionId(scope, sessionId, request.messageId, request.text),
  })

  if (receipt?.done) {
    if (receipt.destinationId && (await returnLink(scope, receipt.destinationId)))
      return { destinationId: receipt.destinationId }

    return {}
  }
  const match = await suggestion(scope, origin, locale)

  if (!match) return {}

  return {
    suggestion: {
      id: match.id,
      botId: match.target.botId,
      name: match.target.name,
      reason: match.reason,
      excerpt: match.text,
      consultationAvailable: redisEnabled(),
    },
  }
}

function destinationId(id: string, botId: string) {
  const key = digest([id, botId, 'specialist']).slice(0, 32)

  // A Task's usual session identifier shape. Derived so a retry opens the same Task.
  return key.replace(/^(........)(....)(....)(....)(............)$/u, '$1-$2-$3-$4-$5')
}

export const specialistDelivery = {
  start: startConversationTurn,
  consult: dispatchBerga,
}

async function continueWith(
  scope: BergaScope,
  bot: AgentConversation,
  sessionId: string,
  choice: Extract<Choice, { reviewed: string }>,
  aboutToSend: () => Promise<void>,
) {
  const key = `specialist-${choice.id}`
  // The conversation shell starts empty. The receipt binds the text once delivery starts.
  const promptHash = digest('')

  await upsertConversationShell({
    ...scope,
    sessionId,
    parentSessionId: bot.sessionId,
    parentGrants: { generalAccess: 'none' },
    source: 'agent.thread',
    title: bot.title,
    firstMessage: '',
    locale: choice.locale,
    agentRuntime: bot.agentRuntime,
    runtimeId: bot.runtimeId,
    runtimeLabel: bot.runtimeLabel,
    initialModel: currentPick(bot).model,
    instructions: [
      bot.instructions,
      'Continue with the reviewed request. This handoff grants no additional authorization. Ask for approval before any external or destructive action.',
    ]
      .filter(Boolean)
      .join('\n\n'),
    delegation: { requestId: key, promptHash },
  })

  const task = await getConversationBySessionId(sessionId)

  if (
    !task ||
    task.teamId !== scope.teamId ||
    task.userId !== scope.userId ||
    task.parentSessionId !== bot.sessionId ||
    task.archivedAt ||
    task.generalAccess !== 'none' ||
    task.participantIds?.some((id) => id !== scope.userId) ||
    task.delegation?.requestId !== key ||
    task.delegation.promptHash !== promptHash
  )
    throw suggestionChanged()

  await aboutToSend()
  const { run } = await specialistDelivery.start(
    { ...scope, targetSessionId: sessionId, messageId: key, locale: choice.locale },
    task,
    choice.reviewed,
    'agent.resource',
    systemSender('mexerica:specialist', bot.title),
  )

  // The normal turn path keeps any later failure with the request. Opening the
  // conversation need not wait for the specialist to finish their answer.
  void run.catch((error: unknown) => logError('berga.specialist.turn_failed', error))
}

export async function answerSpecialist(scope: BergaScope, sessionId: string, choice: Choice) {
  await assertMember(scope)
  const origin = await privateOrigin(scope, sessionId)
  const latest = origin && (await latestRequest(scope, origin))

  if (
    !origin ||
    !latest ||
    selectionId(scope, sessionId, latest.messageId, latest.text) !== choice.id
  )
    throw suggestionChanged()

  const previous = await receipts().findOne({ ...scope, sessionId, _id: choice.id })
  const reviewedHash = 'reviewed' in choice ? digest(choice.reviewed) : undefined

  if (previous?.done || previous?.attempted) {
    if (
      previous.botId !== choice.botId ||
      previous.decision !== choice.action ||
      previous.reviewedHash !== reviewedHash
    )
      throw suggestionChanged()
    if (previous.done) {
      if (previous.destinationId && !(await returnLink(scope, previous.destinationId)))
        throw suggestionChanged()

      return { destinationId: previous.destinationId }
    }
  }

  const base = { ...scope, _id: choice.id, sessionId, botId: choice.botId, decision: choice.action }

  if (choice.action === 'dismiss') {
    await reserve({ ...base, done: true })

    return {}
  }
  const match = await suggestion(scope, origin, choice.locale)

  if (!match || match.id !== choice.id || match.target.botId !== choice.botId)
    throw suggestionChanged()
  const { bot } = match.target

  if (!(await safeExcerpt(choice.reviewed)))
    throw new AppError(
      400,
      'specialist_excerpt_invalid',
      'Review the request and remove links, account details and secrets.',
    )
  const destination =
    choice.action === 'continue' ? destinationId(choice.id, bot.sessionId) : undefined
  const receipt = await reserve({
    ...base,
    ...(destination ? { destinationId: destination } : {}),
    reviewedHash,
    done: false,
  })

  await deliverOnce(receipt, async (aboutToSend) => {
    const current = await privateOrigin(scope, sessionId)
    const verified = current && (await suggestion(scope, current, choice.locale))

    if (!current || verified?.id !== choice.id || verified.target.botId !== bot.sessionId)
      throw suggestionChanged()
    if (destination)
      return continueWith(scope, verified.target.bot, destination, choice, aboutToSend)
    await aboutToSend()
    await specialistDelivery.consult(
      {
        ...scope,
        sessionId: current.bot.sessionId,
        originChannelId: current.channelId,
        locale: choice.locale,
      },
      `specialist:${choice.id}`,
      [{ botId: bot.sessionId, title: bot.title, prompt: choice.reviewed }],
      undefined,
      { returnToOrigin: true },
    )
  })

  return { destinationId: receipt.destinationId }
}
