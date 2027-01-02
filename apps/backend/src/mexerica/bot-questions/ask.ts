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

import { MAX_PASSES, MAX_WAITING, nextPass } from './pass'
import { refuse } from './refusal'
import { atQuestionLimit, questionDay, returnQuestion, takeQuestion } from './usage'

import type { BotPass } from './pass'
import type { ThreadActor } from '@/lib/agent/thread-bridge'

async function classify(actor: ThreadActor, targetId: string, shareApproved?: true) {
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

  const targetBotId = targetBot.sessionId
  const step = nextPass(source.mexericaBotPass, botOwner.sessionId, targetBotId, targetId)

  if (!step) throw await refuse(source, targetId, 'passes', { targetBotId, limit: MAX_PASSES })

  return {
    source,
    targetBotId,
    target: delivery.target,
    step,
    bot: { sessionId: botOwner.sessionId, teamId: actor.teamId, userId: actor.userId },
    now: new Date(),
    limit: config.mexericaBotQuestions.perDay,
  }
}

type Plan = NonNullable<Awaited<ReturnType<typeof classify>>>

const dailyRefusal = ({ source, targetBotId, limit, now }: Plan, targetId: string) =>
  refuse(source, targetId, 'daily', { targetBotId, limit, day: questionDay(now) })

/** Check current limits before asking permission. Sending must still reserve atomically. */
export async function planQuestion(actor: ThreadActor, targetId: string) {
  const plan = await classify(actor, targetId, true)

  if (!plan) return
  if (plan.step.question && (await atQuestionLimit(plan.bot, plan.limit, plan.now)))
    throw await dailyRefusal(plan, targetId)
  try {
    const target = await fallBackBeforeTurn(plan.target, plan.target.userId, false, {
      preview: true,
    })

    await assertTargetCanRun(target, false)
  } catch (error) {
    if (error instanceof AppError && error.code === 'thread_target_unavailable')
      throw await refuse(plan.source, targetId, 'unavailable', {
        targetBotId: plan.targetBotId,
        cause: error,
      })
    throw error
  }
}

/** Spend the reply at its source, so concurrent sends cannot answer the same question twice. */
async function reserveReply({ source, step }: Plan) {
  const pass = source.mexericaBotPass

  if (!pass || step.question) return undefined
  const waiting = pass.waiting ?? []
  const { replies } = step
  const scope = { sessionId: source.sessionId, teamId: source.teamId }
  const { matchedCount } = await agentConversations().updateOne(
    {
      ...scope,
      'claudeCodePreviewContext.activeTurnKey': source.claudeCodePreviewContext?.activeTurnKey ?? {
        $exists: false,
      },
      'mexericaBotPass.passes': pass.passes,
      'mexericaBotPass.turnKey': pass.turnKey ?? { $exists: false },
      'mexericaBotPass.waiting': waiting,
    },
    { $pullAll: { 'mexericaBotPass.waiting': replies } },
  )

  if (!matchedCount) return undefined
  const refunded = { $literal: replies }

  return () =>
    agentConversations().updateOne(scope, [
      {
        $set: {
          mexericaBotPass: {
            $mergeObjects: [
              { $ifNull: ['$mexericaBotPass', { $literal: pass }] },
              {
                waiting: {
                  $slice: [
                    {
                      $concatArrays: [
                        refunded,
                        {
                          $filter: {
                            input: { $ifNull: ['$mexericaBotPass.waiting', []] },
                            cond: { $not: [{ $in: ['$$this', refunded] }] },
                          },
                        },
                      ],
                    },
                    MAX_WAITING,
                  ],
                },
              },
            ],
          },
        },
      },
    ])
}

export async function askBot<T>(
  actor: ThreadActor,
  targetId: string,
  send: (pass?: BotPass) => Promise<T>,
  shareApproved?: true,
  questionId: string = randomUUID(),
): Promise<T> {
  let plan = await classify(actor, targetId, shareApproved)
  let restoreReply: Awaited<ReturnType<typeof reserveReply>>

  for (let attempt = 1; attempt <= 5 && plan && !plan.step.question; attempt++) {
    restoreReply = await reserveReply(plan)
    if (restoreReply) break
    if (attempt === 5)
      throw new AppError(
        409,
        'thread_send_conflict',
        'The conversation changed. Try sending again.',
      )
    plan = await classify(actor, targetId, shareApproved)
  }

  if (!plan) return send()
  const { source, targetBotId, step, bot, limit, now } = plan

  if (!step.question && !restoreReply)
    throw new AppError(409, 'thread_send_conflict', 'The conversation changed. Try sending again.')
  if (step.question && !(await takeQuestion(bot, limit, now)))
    throw await dailyRefusal(plan, targetId)

  try {
    const { passes } = step.pass

    return await send(
      step.question
        ? {
            passes,
            waiting: [
              {
                asker: bot.sessionId,
                passes,
                questionId,
                conversationId: actor.sessionId,
                askedAt: now.getTime(),
              },
            ],
          }
        : step.pass,
    )
  } catch (error) {
    if (step.question)
      await returnQuestion(bot, now).catch((err: unknown) =>
        logError('agent.thread.question_refund_failed', err, { session_id: actor.sessionId }),
      )
    if (restoreReply)
      await restoreReply().catch((err: unknown) =>
        logError('agent.thread.reply_restore_failed', err, { session_id: actor.sessionId }),
      )
    if (error instanceof AppError && error.code === 'thread_target_unknown')
      throw await refuse(source, targetId, 'unknown')
    if (error instanceof AppError && error.code === 'thread_target_unavailable')
      throw await refuse(source, targetId, 'unavailable', { targetBotId, cause: error })
    throw error
  }
}
