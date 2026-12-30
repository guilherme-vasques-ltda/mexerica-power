import { requestPeriodEnabled } from '@/config/mexerica-berga-autopilot'
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { sameBoundary } from '@/mexerica/reserved-bots/boundary'

import { plainAnswer, sameAnswer, suggestionHistory } from './answer-suggestions'
import { validateAutoDraft } from './autopilot-auto-policy'
import { digest } from './autonomy-store'
import { bergaRequests } from './dispatch-store'
import { isPeriodQuestion, recoverPeriod } from './request-period'
import { privateForOwner, reloadRequestSource } from './request-source'
import { isBergaStep } from './step-key'

import type { AnswerSuggestion } from './answer-suggestions'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-channel-reply'

const PREFIX = 'request-period:'
const HISTORY_PREFIX = 'answer-history-v2:'

export const isHistoryV2 = (confirmation: string) => confirmation.startsWith(HISTORY_PREFIX)

export const isRequestPeriod = (confirmation: string) => confirmation.startsWith(PREFIX)

type RequestPeriod = {
  source: 'request'
  requestId: string
  citation: string
  answeredAt: string
  choices?: string[]
  text?: string
}

async function stepFor(task: AgentConversation) {
  const { userId, teamId, sessionId, delegation } = task

  const key = delegation?.requestId

  if (!teamId || !key || !isBergaStep(key) || !task.parentSessionId) return
  const match = { sessionId, key, botId: task.parentSessionId }
  const job = await bergaRequests().findOne({ userId, teamId, steps: { $elemMatch: match } })
  const step = job?.steps.find(({ sessionId: id, key }) => id === sessionId && key === match.key)

  if (job?.requestSource && step) return { job, step, match, scope: { userId, teamId } }
}

async function destination(task: AgentConversation, botId: string, teamId: string) {
  if (
    !privateForOwner(task, task.userId, teamId) ||
    task.metadata?.source !== 'agent.thread' ||
    task.kind ||
    task.originChannelIds?.length ||
    !task.delegation?.ready
  )
    return false
  const [bot, links] = await Promise.all([
    agentConversations().findOne({ sessionId: botId, userId: task.userId, teamId }),
    externalLinks([task.sessionId, botId]),
  ])

  return Boolean(
    bot &&
    isBot(bot) &&
    privateForOwner(bot, task.userId, teamId) &&
    internal(bot, teamId, links) &&
    internal({ ...task, metadata: undefined }, teamId, links),
  )
}

async function requestPeriod(task: AgentConversation, request: InputRequest, key: string) {
  if (
    !requestPeriodEnabled() ||
    request.about?.length ||
    request.channelId ||
    request.slackMessages?.length ||
    request.slackPublishPending ||
    (request.expiresAt && request.expiresAt <= new Date())
  )
    return
  const linked = await stepFor(task)

  if (!linked) return
  const { job, step, scope } = linked

  if (
    !job.requestSource ||
    job.status !== 'running' ||
    job.stopRequestedAt ||
    job.pausedAt ||
    job.deadlineAt <= new Date() ||
    (step.status !== 'running' && step.status !== 'waiting') ||
    step.repeat ||
    !(await destination(task, step.botId, scope.teamId)) ||
    !(await sameBoundary(job.originSessionId, step.botId))
  )
    return
  if (step.mutedPeriodQuestions?.includes(request.id)) return null
  const source = await reloadRequestSource(job, job.requestSource)

  if (!source) return
  if (!Number.isFinite(source.saidAt.getTime())) return null
  if (source.saidAt > request.askedAt) return
  const answer = recoverPeriod(source.citation, request)

  if (!answer) return isPeriodQuestion(request.question) ? null : undefined

  return {
    ...answer,
    source: 'request',
    citation: source.citation,
    answeredAt: source.saidAt.toISOString(),
    requestId:
      PREFIX + digest([job._id, task._id, request.id, key, request.revision ?? 0, source.version]),
  } satisfies RequestPeriod
}

export async function suggestAnswerV2(
  task: AgentConversation,
  requestId: string,
): Promise<AnswerSuggestion | RequestPeriod | null> {
  const history = await suggestionHistory(task, requestId)

  if (!history || history.blocked) return null
  const period = await requestPeriod(task, history.request, history.key).catch(() => null)

  if (period === null) return null
  const previous = history.suggestion

  if (period) return !previous || sameAnswer(previous, period) ? period : null
  if (!previous) return null

  return {
    ...previous,
    requestId:
      HISTORY_PREFIX + digest([task._id, requestId, history.request.revision ?? 0, previous]),
  }
}

export async function confirmRequestPeriod(
  task: AgentConversation,
  requestId: string,
  confirmation: string,
  revision: number | undefined,
  answer: DecisionAnswer,
  edited: boolean,
) {
  const request = task.inputRequests?.find((entry) => entry.id === requestId)
  const said = request && plainAnswer(request, answer)

  if (!request || !said || revision !== (request.revision ?? 0)) return null
  const suggestion = await suggestAnswerV2(task, requestId)

  return suggestion &&
    'source' in suggestion &&
    suggestion.requestId === confirmation &&
    (sameAnswer(suggestion, said) ||
      (edited && !!said.text && !validateAutoDraft(said.text, undefined)))
    ? suggestion
    : null
}

export async function confirmHistoryV2(
  task: AgentConversation,
  requestId: string,
  confirmation: string,
  answer: DecisionAnswer,
) {
  const request = task.inputRequests?.find((entry) => entry.id === requestId)
  const said = request && plainAnswer(request, answer)

  if (!said) return null
  const suggestion = await suggestAnswerV2(task, requestId)

  return suggestion?.requestId === confirmation && sameAnswer(suggestion, said) ? suggestion : null
}

/** Hide the recovered period on this card, including if only the current request provided it. */
export async function muteRequestPeriod(
  task: AgentConversation,
  requestId: string,
  muted: boolean,
  confirmation: string,
) {
  if (!requestPeriodEnabled() || !isRequestPeriod(confirmation)) return false
  const linked = await stepFor(task)

  if (!linked) return false
  const { job, step, scope, match } = linked
  const field = 'steps.$.mutedPeriodQuestions'

  if (muted) {
    const suggestion = await suggestAnswerV2(task, requestId)

    if (!suggestion || suggestion.requestId !== confirmation) return false
  } else if (!step.mutedPeriodQuestions?.includes(requestId)) return false

  const result = await bergaRequests().updateOne(
    { _id: job._id, ...scope, steps: { $elemMatch: match } },
    muted ? { $addToSet: { [field]: requestId } } : { $pull: { [field]: requestId } },
  )

  return result.matchedCount > 0
}
