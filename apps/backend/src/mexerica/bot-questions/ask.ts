import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  authorizeThreadActor,
  authorizeThreadDelivery,
  assertTargetCanRun,
} from '@/lib/agent/thread-bridge'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { isBerga } from '@/mexerica/berga/marker'
import { botDeletions } from '@/mexerica/bot-deletion/store'
import { resolveBotAncestor } from '@/mexerica/bot-dispatch/resource-guard'

import { MAX_PASSES, nextPass } from './pass'
import { throwDeliveryRefusal, refuse } from './refusal'
import { refundReply, spendReply } from './reply-store'
import { finishKeyedSend, hasSendReceipt, reserveKeyedSend, sendReceiptScope } from './send-receipt'
import {
  atQuestionLimit,
  ensureQuestionUsageIndex,
  questionDay,
  returnQuestion,
  takeQuestion,
} from './usage'

import type { BotPass } from './pass'
import type { ThreadActor } from '@/lib/agent/thread-bridge'

async function questionRoute(actor: ThreadActor, targetId: string, shareApproved?: true) {
  if (!config.mexericaBotQuestions.enabled) return
  const source = await getConversationBySessionId(actor.sessionId)

  if (!source || isBerga(source)) return
  const botOwner = await resolveBotAncestor(source)

  if (!botOwner || !isBot(botOwner) || isBerga(botOwner)) return
  await authorizeThreadActor(actor)
  if (targetId === source.sessionId) throw await refuse(source, targetId, 'self')

  const target = await getConversationBySessionId(targetId)

  if (!target) {
    const deleted = await botDeletions().findOne(
      { sessionIds: targetId, teamId: actor.teamId, userId: actor.userId },
      { projection: { _id: 1 } },
    )

    throw await refuse(source, targetId, deleted ? 'deleted' : 'unknown')
  }
  if (target.userId !== actor.userId || target.teamId !== actor.teamId || target.botTopicOf)
    throw await refuse(source, targetId, 'unknown')
  const targetBot = await resolveBotAncestor(target)

  if (!targetBot || !isBot(targetBot) || isBerga(targetBot)) return
  if (botOwner.sessionId === targetBot.sessionId) return

  let delivery: Awaited<ReturnType<typeof authorizeThreadDelivery>>

  try {
    delivery = await authorizeThreadDelivery({ ...actor, targetSessionId: targetId, shareApproved })
  } catch (error) {
    if (error instanceof AppError && error.code === 'thread_target_unknown')
      throw await refuse(source, targetId, 'unknown')
    throw error
  }

  return {
    source,
    targetBotId: targetBot.sessionId,
    target: delivery.target,
    bot: { sessionId: botOwner.sessionId, teamId: actor.teamId, userId: actor.userId },
    now: new Date(),
    limit: config.mexericaBotQuestions.perDay,
  }
}

async function classify(actor: ThreadActor, targetId: string, shareApproved?: true) {
  const route = await questionRoute(actor, targetId, shareApproved)

  if (!route) return
  const { source, bot, targetBotId } = route
  const step = nextPass(source.mexericaBotPass, bot.sessionId, targetBotId, targetId)

  if (!step) throw await refuse(source, targetId, 'passes', { targetBotId, limit: MAX_PASSES })

  return { ...route, step }
}

type Plan = NonNullable<Awaited<ReturnType<typeof classify>>>

const dailyRefusal = ({ source, targetBotId, limit, now }: Omit<Plan, 'step'>, targetId: string) =>
  refuse(source, targetId, 'daily', { targetBotId, limit, day: questionDay(now) })

/** Check current limits before asking permission. Sending must still reserve atomically. */
export async function planQuestion(actor: ThreadActor, targetId: string, messageId?: string) {
  const auth = { ...actor, targetSessionId: targetId, shareApproved: true as const }
  const replay = async () => {
    if (!messageId || !(await hasSendReceipt(actor, messageId))) return false
    await authorizeThreadDelivery(auth)

    return true
  }

  if (await replay()) return
  const route = await questionRoute(actor, targetId, true)

  if (!route) return
  const { source, targetBotId, bot, now, limit } = route
  const step = nextPass(source.mexericaBotPass, bot.sessionId, targetBotId, targetId)

  if (!step) {
    if (await replay()) return
    throw await refuse(source, targetId, 'passes', { targetBotId, limit: MAX_PASSES })
  }
  if (step.question && (await atQuestionLimit(bot, limit, now))) {
    if (await replay()) return
    throw await dailyRefusal(route, targetId)
  }
  try {
    const target = await fallBackBeforeTurn(route.target, route.target.userId, false, {
      preview: true,
    })

    await assertTargetCanRun(target, false)
  } catch (error) {
    if (error instanceof AppError && error.code === 'thread_target_unavailable') {
      if (await replay()) return
      throw await refuse(source, targetId, 'unavailable', { targetBotId, cause: error })
    }
    throw error
  }
}

type Send<T> = (pass?: BotPass, beforeDelivery?: () => void) => Promise<T>
const sendConflict = () =>
  new AppError(409, 'thread_send_conflict', 'The conversation changed. Try sending again.')

function questionPass(
  actor: ThreadActor,
  botId: string,
  questionId: string,
  passes: number,
  at: Date,
): BotPass {
  return {
    passes,
    waiting: [
      { asker: botId, passes, questionId, conversationId: actor.sessionId, askedAt: at.getTime() },
    ],
  }
}

async function askKeyed<T>(
  actor: ThreadActor,
  targetId: string,
  send: Send<T>,
  shareApproved: true | undefined,
  messageId: string,
) {
  const scope = sendReceiptScope(actor, messageId)
  const auth = { ...actor, targetSessionId: targetId, shareApproved }

  if (config.mexericaBotQuestions.enabled && !(await hasSendReceipt(actor, messageId)))
    await ensureQuestionUsageIndex()
  type Refusal = { route: Omit<Plan, 'step'>; reason: 'passes' | 'daily' }
  const outcome = await reserveKeyedSend<Refusal>(scope, async (session) => {
    const route = await questionRoute(actor, targetId, shareApproved)

    if (!route) {
      await authorizeThreadDelivery(auth)

      return { send: {} }
    }

    const { bot, targetBotId, now, limit } = route
    const source = await agentConversations().findOne(
      { sessionId: actor.sessionId, teamId: actor.teamId, userId: actor.userId },
      { session },
    )

    if (!source) throw sendConflict()
    const step = nextPass(source.mexericaBotPass, bot.sessionId, targetBotId, targetId)

    if (!step) return { refused: { route, reason: 'passes' } }
    if (step.question) {
      if (!(await takeQuestion(bot, limit, now, session)))
        return { refused: { route, reason: 'daily' } }

      return {
        send: {
          pass: questionPass(actor, bot.sessionId, messageId, step.pass.passes, now),
          targetBotId,
          debit: { botId: bot.sessionId, at: now },
        },
      }
    }
    const reply = await spendReply(source, step.replies, session)

    if (!reply) throw sendConflict()

    return { send: { pass: step.pass, targetBotId, debit: { reply } } }
  })

  if ('refused' in outcome) {
    const { route, reason } = outcome.refused
    const { source, targetBotId } = route

    throw reason === 'daily'
      ? await dailyRefusal(route, targetId)
      : await refuse(source, targetId, 'passes', { targetBotId, limit: MAX_PASSES })
  }

  let handedOff = false
  const finish = (refund: boolean) =>
    finishKeyedSend(scope, refund).catch((err: unknown) =>
      logError('agent.thread.send_receipt_finish_failed', err, { session_id: actor.sessionId }),
    )

  try {
    await authorizeThreadDelivery(auth)
    const result = await send(outcome.send.pass, () => {
      handedOff = true
    })

    await finish(false)

    return result
  } catch (error) {
    // A queue refusal withdraws the enqueue. Other errors after handoff may have accepted it.
    await finish(
      !handedOff || (error instanceof AppError && error.code === 'conversation_queue_unavailable'),
    )
    const { targetBotId } = outcome.send

    if (targetBotId && error instanceof AppError && error.code.startsWith('thread_target_'))
      await throwDeliveryRefusal(error, targetId, targetBotId, await authorizeThreadActor(actor))
    throw error
  }
}

export async function askBot<T>(
  actor: ThreadActor,
  targetId: string,
  send: Send<T>,
  shareApproved?: true,
  questionId: string = randomUUID(),
  keyed?: true,
): Promise<T> {
  if (keyed) return askKeyed(actor, targetId, send, shareApproved, questionId)
  let plan = await classify(actor, targetId, shareApproved)
  let reply: Awaited<ReturnType<typeof spendReply>>

  for (let attempt = 1; attempt <= 5 && plan && !plan.step.question; attempt++) {
    reply = await spendReply(plan.source, plan.step.replies)
    if (reply) break
    if (attempt === 5) throw sendConflict()
    plan = await classify(actor, targetId, shareApproved)
  }

  if (!plan) return send()
  const { source, targetBotId, step, bot, limit, now } = plan

  if (!step.question && !reply) throw sendConflict()
  if (step.question && !(await takeQuestion(bot, limit, now)))
    throw await dailyRefusal(plan, targetId)

  try {
    return await send(
      step.question
        ? questionPass(actor, bot.sessionId, questionId, step.pass.passes, now)
        : step.pass,
    )
  } catch (error) {
    if (step.question)
      await returnQuestion(bot, now).catch((err: unknown) =>
        logError('agent.thread.question_refund_failed', err, { session_id: actor.sessionId }),
      )
    if (reply)
      await refundReply({ sessionId: source.sessionId, teamId: actor.teamId }, reply).catch(
        (err: unknown) =>
          logError('agent.thread.reply_restore_failed', err, { session_id: actor.sessionId }),
      )

    return throwDeliveryRefusal(error, targetId, targetBotId, source)
  }
}
