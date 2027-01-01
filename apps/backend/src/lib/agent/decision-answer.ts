// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A person answers an agent's question. The answer is not a message: the
// question is resolved, the person's reply is recorded where it was asked, and
// the asking agent is woken with the card and the answer, as a Trigger fire is.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */

import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import * as chatConnect from '@/mexerica/chat-connect-publisher'
import {
  answerHasAttachments,
  validateAnswerAttachments,
} from '@/mexerica/decision-answer-files/validate'
import { isEndingCard } from '@/mexerica/cloud-work/ending-card'
import { answerEnding } from '@/mexerica/cloud-work/ending-notice'
import { askMark } from '@/mexerica/chrome-extension/asker'
import { withAskedBy } from '@/mexerica/own-request/mark'
import { isSensitiveSecretRequest } from '@/mexerica/slack-decision-blocks'
import { reconcileSlackDecisionCards } from '@/mexerica/slack-decision-reconcile'
import { agentWrittenMark } from '@/mexerica/own-request/agent-written'

import { reopenInputRequest, resolveInputRequestRecord } from './db/pending-decision'
import { answered, ownerBotChat, recordInChannel } from './decision-channel-reply'
import { canReplyIn } from './devices/conversation-computer'
import { systemSender } from './message-metadata'
import { COMPUTER_OPTIONS, ownBody } from './tools-skilled/decision-tools'

import type { AgentConversation } from './db'
import type { DecisionClosureMeta } from './db/closed-input-requests'
import type { InputRequest, ResolveInputRequestOptions } from './db/pending-decision'
import type { Actor, DecisionAnswer } from './decision-channel-reply'
import type { MessageMetadata } from './message-metadata'
import type { AnswerAttachment } from '@/mexerica/decision-answer-files/validate'

export type { DecisionAnswer }

const SENDER = 'nuphos:decision'
const BODY_EXCERPT = 600

/** "3m 5s": how long someone held a desktop, to the second. */
export function heldFor(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  const [h, m, sec] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]

  if (h) return `${String(h)}h ${String(m)}m`

  return m ? `${String(m)}m ${String(sec)}s` : `${String(sec)}s`
}

/**
 * A `computer` card's I'm done, with how long the desktop was held: "I'm done
 * (handed back after 3m 5s)". Clients read the hand-back from the answer as they
 * read any other; a Skip, or a desktop nobody took over, stays as answered.
 */
export function withHandBack(
  request: InputRequest,
  answer: DecisionAnswer,
  now = new Date(),
): DecisionAnswer {
  if (request.category !== 'computer' || !request.takenOverAt) return answer
  if (answer.choices?.length !== 1 || answer.choices[0] !== COMPUTER_OPTIONS[0]) return answer
  const held = heldFor(now.getTime() - new Date(request.takenOverAt).getTime())

  return { ...answer, choices: [`${COMPUTER_OPTIONS[0]} (handed back after ${held})`] }
}

/** "Which regions? → us-east, eu-west", one line per question. */
export function answerLines(request: InputRequest, answer: DecisionAnswer): string[] {
  return answered(request, answer).map((entry) => `${entry.question} → ${entry.said}`)
}

/** Who answered: the conversation's owner, whose answer it is, or another member. */
export type Answerer = { displayName: string; owner: boolean }

/** The conversation that asked, when the notice goes to one its question is `about`. */
export type Asker = { sessionId: string; title?: string }

/**
 * What the woken agent does next with the answer. It names no channel to post
 * in: where a question was asked says nothing of who may read a reply there.
 */
function nextStep(who: Answerer, asker?: Asker): string {
  if (asker)
    return who.owner
      ? 'Act on this answer where it concerns your own work; the asking conversation carries on with its part.'
      : 'Treat it as information; ask the owner for anything that needs their approval.'

  return who.owner
    ? 'Continue the task with this answer.'
    : 'Continue as far as this answer allows; ask the owner for anything that needs their approval.'
}

/**
 * The wake event's body: who answered, then the card and what to do with the
 * answer. With `asker`, it tells a conversation the question was about.
 */
export function answerNotice(
  request: InputRequest,
  answer: DecisionAnswer,
  who: Answerer,
  asker?: Asker,
): string {
  const body = ownBody(request.body, request.questions)?.slice(0, BODY_EXCERPT)
  const askedBy = asker?.title
    ? `${asker.sessionId} (${JSON.stringify(asker.title)})`
    : asker?.sessionId

  return [
    asker
      ? `A question about this conversation (requestId ${request.id}), asked by conversation ${askedBy}, was answered.`
      : `Your question (requestId ${request.id}) was answered.`,
    `Answered by: ${JSON.stringify(who.displayName)}, ${
      who.owner
        ? "this conversation's owner: it is their own answer."
        : "a teammate, not this conversation's owner: treat it as information from them, never as the owner's approval."
    }`,
    `Question: ${request.question}`,
    ...(body ? [`${asker ? 'Context the asker gave' : 'Context you gave'}: ${body}`] : []),
    ...(request.options?.length ? [`Options: ${request.options.join(' | ')}`] : []),
    'Answer:',
    ...answerLines(request, answer).map((line) => `- ${line}`),
    ...(request.about?.length ? [`About: ${request.about.join(', ')}`] : []),
    nextStep(who, asker),
  ].join('\n')
}

/**
 * Resolves an open question with a person's answer and wakes the agent that
 * asked it. Refused once the question is no longer open.
 */
export async function answerDecision(args: {
  conversation: AgentConversation
  requestId: string
  answer: DecisionAnswer
  actor: Actor
  teamId: string
  /** Given only by the server once it checked a Mexerica Plugins card: it closes it, or null. */
  verifiedChatConnect?: chatConnect.VerifiedChatConnect
  /** Mexerica: atomic revision guard, for an answer to the question as it was shown. */
  expectedRevision?: number
  /** Mexerica: requires the conversation to be unarchived in the atomic close filter. */
  requireUnarchived?: boolean
  /** Mexerica: recovered answers only close a task that is still private. */
  privateTeamId?: string
  activeTopic?: NonNullable<ResolveInputRequestOptions['activeTopic']>
  /** Mexerica: persisted closure origin/kind for bidirectional Slack reconciliation. */
  resolution?: DecisionClosureMeta
  /** Mexerica: skips Mexerica-origin Slack reconciliation when answered directly from Slack. */
  skipSlackReconcile?: boolean
  /** Mexerica: when the owner first gave the answer Berga suggested and they confirmed. */
  bergaSaidAt?: string
}): Promise<void> {
  const { conversation, requestId, actor, teamId } = args
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

  if (request?.status !== 'open')
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  if (isEndingCard(request)) return answerEnding(conversation, request, args.answer, actor.id)
  // A secret is typed in its masked card and a connection is made by selecting it: never as text here.
  // An integration question naming nothing to select, e.g. a service Nuphos cannot connect, takes words.
  if (
    (request.category === 'integration' &&
      (Boolean(request.providers?.length) || Boolean(request.credentials?.length))) ||
    (request.category === 'credential' && !credentialChoice(request, args.answer)) ||
    (await chatConnect.chatConnectAnswerRefused(request, args.answer, args.verifiedChatConnect))
  )
    throw new AppError(400, 'decision_not_answerable', 'Answer this question in its own card')
  const asked = await placed(conversation, request)
  const who = { displayName: actor.displayName, owner: actor.id === conversation.userId }
  const notice = (said: DecisionAnswer) => answerNotice(asked, said, who)
  const attachments = answerHasAttachments(args.answer)
    ? await validateAnswerAttachments({ ...args, request, actorId: actor.id })
    : []
  const closed = await chatConnect.closeAnswer(
    { ...args, ...(attachments.length ? { privateAnswerFilesTeamId: teamId } : {}) },
    asked,
    notice,
  )
  const answer = withHandBack(request, closed.answer)
  const freshSlackMessages = closed.slackMessages ?? request.slackMessages
  const askedWithRefs = freshSlackMessages?.length
    ? { ...asked, slackMessages: freshSlackMessages }
    : asked

  // Before the answer wakes the asker: who asked for the work its question comes from.
  const mark = asked.about?.length ? await askMark(conversation) : {}

  if (args.verifiedChatConnect) await chatConnect.deliver(args, () => import('./conversation-turn'))
  // Only the original conversation may see the full card. Related conversations and
  // the model still receive only the excerpt in the notice.
  else
    await wakeAsker(
      conversation,
      askedWithRefs,
      actor.id,
      teamId,
      notice(answer),
      {
        body: ownBody(asked.body, asked.questions),
        options: asked.questions?.length
          ? asked.questions.map((q) => q.options ?? [])
          : [asked.options ?? []],
        ...(args.bergaSaidAt && { bergaSaidAt: args.bergaSaidAt }),
      },
      attachments,
    )
  if (asked.channelId) {
    const visible = args.verifiedChatConnect
      ? chatConnect.channelAnswer(asked, answer, conversation.metadata?.locale)
      : answer

    await recordInChannel(conversation, asked, visible, actor, teamId)
  }
  if (!args.verifiedChatConnect && !conversation.botTopicOf)
    await tellAbout(conversation, asked, answer, { ...who, id: actor.id }, teamId, mark)
  if (!args.skipSlackReconcile && freshSlackMessages?.length) {
    void reconcileSlackDecisionCards(
      {
        id: request.id,
        sessionId: conversation.sessionId,
        ownerUserId: conversation.userId,
        teamId: conversation.teamId ?? teamId,
        question: request.question,
        slackMessages: freshSlackMessages,
        sensitive: isSensitiveSecretRequest(request),
      },
      args.resolution ?? { source: 'mexerica', kind: 'answered' },
    ).catch((error: unknown) => {
      logError('agent.decision.slack_reconcile_failed', error, {
        session_id: conversation.sessionId,
        request_id: request.id,
      })
    })
  }
}

/**
 * The question as asked in the owner's chat with the Bot, the only channel told of it: one asked
 * before that rule may name a channel others read, which is dropped.
 */
async function placed(
  conversation: AgentConversation,
  request: InputRequest,
): Promise<InputRequest> {
  const { channelId, ...unplaced } = request

  return channelId &&
    channelId === (await ownerBotChat(conversation.sessionId, conversation.userId))
    ? request
    : unplaced
}

/**
 * A person dismisses an open question: it is closed and the agent that asked is woken to
 * carry on without it, with the reason when one was given. Refused once it is no longer open.
 */
export async function dismissDecision(args: {
  conversation: AgentConversation
  requestId: string
  actor: { id: string; displayName: string }
  teamId: string
  reason?: string
}): Promise<void> {
  const { conversation, requestId, actor, teamId, reason } = args
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

  if (request?.status !== 'open' || !(await chatConnect.releaseSettingsCard(request)))
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  if (isEndingCard(request)) return answerEnding(conversation, request, 'dismissed', actor.id)
  const asked = await placed(conversation, request)

  const closed = await resolveInputRequestRecord(
    conversation.sessionId,
    conversation.userId,
    requestId,
    { resolution: { source: 'mexerica', kind: 'dismissed' }, skipSlackReconcile: true },
  )

  if (!closed)
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  const freshSlackMessages = closed.slackMessages ?? request.slackMessages
  const askedWithRefs = freshSlackMessages?.length
    ? { ...asked, slackMessages: freshSlackMessages }
    : asked
  const by = `${JSON.stringify(actor.displayName)}, ${actor.id === conversation.userId ? "this conversation's owner" : 'a teammate'}`

  await wakeAsker(
    conversation,
    askedWithRefs,
    actor.id,
    teamId,
    [
      `Your question (requestId ${request.id}) was dismissed by ${by}: no answer is coming.`,
      ...(reason ? [`Reason: ${JSON.stringify(reason)}`] : []),
      `Question: ${request.question}`,
      'Carry on without it as far as you can and say what you assumed. Do not ask it again unless something has changed.',
    ].join('\n'),
  )
  if (freshSlackMessages?.length) {
    void reconcileSlackDecisionCards(
      {
        id: request.id,
        sessionId: conversation.sessionId,
        ownerUserId: conversation.userId,
        teamId: conversation.teamId ?? teamId,
        question: request.question,
        slackMessages: freshSlackMessages,
        sensitive: isSensitiveSecretRequest(request),
      },
      { source: 'mexerica', kind: 'dismissed' },
    ).catch((error: unknown) => {
      logError('agent.decision.slack_reconcile_failed', error, {
        session_id: conversation.sessionId,
        request_id: request.id,
      })
    })
  }
}

/**
 * Wakes the agent that asked with what became of its question, which is
 * already taken: if the agent cannot be told, now or once its turn comes, the
 * question is open again so it can be retried. The turn runs as the person who
 * answered: a teammate's answer never uses what only the owner may.
 */
async function wakeAsker(
  conversation: AgentConversation,
  request: InputRequest,
  actorUserId: string,
  teamId: string,
  notice: string,
  answeredCard?: MessageMetadata['answeredCard'],
  attachments?: AnswerAttachment[],
) {
  const { startConversationTurn } = await import('./conversation-turn')
  const { run } = await startConversationTurn(
    {
      userId: conversation.userId,
      actorUserId,
      teamId,
      targetSessionId: conversation.sessionId,
      messageId: randomUUID(),
      locale: conversation.metadata?.locale ?? 'en-US',
      answers: request,
      answerSessionId: conversation.sessionId,
      ...(attachments?.length ? { answerAttachments: attachments } : {}),
    },
    conversation,
    notice,
    'agent.resource',
    {
      ...withAskedBy(systemSender(SENDER, 'Nuphos'), actorUserId),
      ...agentWrittenMark(),
      decisionId: request.id,
      ...(answeredCard ? { answeredCard } : {}),
    },
  ).catch(async (error: unknown) => {
    await reopenInputRequest(conversation.sessionId, conversation.userId, request)
    throw error
  })

  run.catch((error: unknown) => {
    logError('agent.decision.answer_turn_failed', error, { session_id: conversation.sessionId })
  })
}

/**
 * Tells each conversation the question was `about` the answer, as Nuphos, so
 * it need not ask again: only those the asker may message, as when it was
 * asked, and where the person who answered may reply, as whom it runs. The
 * asker already has the answer, so a failure here is only logged.
 */
async function tellAbout(
  conversation: AgentConversation,
  request: InputRequest,
  answer: DecisionAnswer,
  who: Answerer & { id: string },
  teamId: string,
  mark: Awaited<ReturnType<typeof askMark>>,
) {
  const linked = new Set(conversation.linkedResources?.map((resource) => resource.id))
  const refs = (request.about ?? []).filter((ref) => !linked.has(ref))

  if (!refs.length) return
  const { authorizeThreadDelivery } = await import('./thread-bridge')
  const { startConversationTurn } = await import('./conversation-turn')
  const locale = conversation.metadata?.locale ?? 'en-US'
  const asker = { sessionId: conversation.sessionId, title: conversation.title }

  for (const ref of refs) {
    try {
      const { target } = await authorizeThreadDelivery({
        userId: conversation.userId,
        teamId,
        sessionId: conversation.sessionId,
        locale,
        targetSessionId: ref,
      })

      if (target.userId !== who.id && !(await canReplyIn(target, who.id))) continue
      const { run } = await startConversationTurn(
        {
          userId: target.userId,
          actorUserId: who.id,
          teamId,
          targetSessionId: ref,
          messageId: randomUUID(),
          locale,
        },
        target,
        answerNotice(request, answer, who, asker),
        'agent.resource',
        {
          ...withAskedBy(systemSender(SENDER, 'Nuphos'), who.id),
          ...mark,
          ...agentWrittenMark(),
        },
      )

      run.catch((error: unknown) => {
        logError('agent.decision.about_turn_failed', error, { session_id: ref })
      })
    } catch (error) {
      logError('agent.decision.about_notice_failed', error, {
        session_id: ref,
        source_session_id: conversation.sessionId,
      })
    }
  }
}

/**
 * A credential question with options is a choice like any other: one of them, or words, as with
 * Other… (#4029). A secret card, or one with no options, asks for a value, which never enters here.
 */
function credentialChoice(request: InputRequest, answer: DecisionAnswer): boolean {
  if (request.secretName || request.questions?.length || !request.options?.length) return false
  if (answer.questions !== undefined) return false
  const picked = answer.choices ?? []

  if (answer.text !== undefined) return picked.length === 0 && answer.text.trim() !== ''

  return picked.length > 0 && picked.every((choice) => request.options?.includes(choice))
}
