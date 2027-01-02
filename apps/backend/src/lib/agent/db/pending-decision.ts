// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { Collection } from 'mongodb'

import { ownBody, withQuestionsInBody } from '@/lib/agent/tools-skilled/decision-tools'
import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'
import { queueWebhookEvents } from '@/lib/webhooks/store'
import { wakeConversationLifecycle } from '@/mexerica/conversation-lifecycle/wake'
import { privateAnswerConversationFilter } from '@/mexerica/decision-answer-files/scope'
import { slackDecisionCardHooks } from '@/mexerica/slack-decision-hooks'
import {
  enqueueSlackDecisionReconcileRetry,
  ensureSlackDecisionRetryIndexes,
} from '@/mexerica/slack-decision-retry-store'
import {
  resetCardProgress,
  runSerializedForRequest,
  slackCardKey,
} from '@/mexerica/slack-decision-sync'

import {
  closeInputRequest,
  closeInputRequestRecord,
  closeInputRequestsWhere,
} from './closed-input-requests'
import { agentConversations } from './shared'

import type { ClosedInputRequest, DecisionClosureMeta } from './closed-input-requests'
import type { AgentConversation } from './shared'
import type { SecretField } from '@/lib/agent/tools-skilled/decision-secrets'
import type { PersonalCredentialRef } from '@/lib/agent/tools-skilled/decision-tools'
import type { ExplicitUserDecision } from '@/lib/agent/tools-skilled/types'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'
import type { CloudKeysAsk } from '@/mexerica/cloud-work/keys-card'
import type { OptionDetail } from '@/mexerica/option-images/types'
import type { StoredExplanation } from '@/mexerica/question-explain/record'
import type { ClientSession, Document, Filter } from 'mongodb'

/**
 * A request_user_decision card the owner has to answer, kept on the conversation
 * so an Inbox can list it across sessions. `id` is the card's tool call id. The
 * conversation keeps only open requests: answering, dismissing or withdrawing
 * one moves it to `closedInputRequests`.
 */
export type InputRequest = ExplicitUserDecision & {
  id: string
  /** Mexerica: more about one of `options`, a picture included; only the owner gets the picture. */
  optionDetails?: OptionDetail[]
  /** Reuse key of an unchanged ordinary question within its own authenticated turn. */
  privateClarificationKey?: string
  /** The secret a `credential` request asks for, so its secure card finds it. */
  secretName?: string
  /** The details a `credential` request asks for in one card, and the site they are entered on. */
  fields?: SecretField[]
  site?: string
  /** Mexerica: `vault` when its card saves the secret to the person's Vault, on an app that can. */
  secretDestination?: 'vault'
  /** The plan (#N) a plan's approval question decides. */
  planId?: string
  /** The owner's chat with the Bot that asked: the answer is recorded there and the agent replies there. */
  channelId?: string
  /** The providers an `integration` request asks to connect, so its Connect card lists them. */
  providers?: string[]
  /** The member's own credentials an `integration` request asks for: only selecting one answers it. */
  credentials?: PersonalCredentialRef[]
  /** The linked resources and sub-agent threads it is about: their changes remind the agent of it. */
  about?: string[]
  /** The desktop a `computer` request hands over: its Box, its display and the title its card shows. */
  desktop?: ComputerDesktop
  /** When someone first took that desktop over, for how long they held it. */
  takenOverAt?: Date
  askedAt: Date
  /** When the agent last corrected it with update_user_decision. */
  updatedAt?: Date
  /** Set aside by the owner: out of their Inbox until then, still answerable where it was asked. */
  snoozedUntil?: Date
  /** When it stops mattering: then it is withdrawn unanswered. */
  expiresAt?: Date
  /** Mexerica: incremented on update_user_decision so an answer to the question as it was is refused. */
  revision?: number
  /** Mexerica: true once a Slack card publish is in flight, so concurrent closure preserves `resolution`. */
  slackPublishPending?: boolean
  /** Mexerica: Slack decision card message(s) posted for bidirectional reconciliation. */
  slackMessages?: SlackDecisionMessageRef[]
  /** Mexerica: the plainer words a person asked for (MEP-1740); never an answer. */
  explain?: StoredExplanation
  /** Mexerica (MEP-1782): the automation's stop point it asks about, as its owner wrote it. */
  stopPoint?: string
  /** Mexerica (MEP-1782): every stop point of the run that asked, for the turn its answer starts. */
  runStopPoints?: string[]
  /** Mexerica: the project's keys a cloud computer's work asks for, names and never values. */
  cloudKeys?: CloudKeysAsk
  /** Always 'open': clients still filter on it. */
  status: 'open'
}

export type SlackDecisionMessageRef = {
  workspaceId: string
  channel: string
  ts: string
  threadTs?: string
  teamId?: string
}

export type ResolveInputRequestOptions = {
  expectedRevision?: number
  requireUnarchived?: boolean
  privateTeamId?: string
  privateAnswerFilesTeamId?: string
  activeTopic?: { teamId: string; botTopicOf: string; request: Filter<InputRequest> }
  resolution?: DecisionClosureMeta
  skipSlackReconcile?: boolean
}

export type ComputerDesktop = { deviceId: string; display: number; title: string }

/** The questions a conversation document keeps for its owner. */
export type ConversationInputRequests = {
  /** The open questions asked through request_user_decision. */
  inputRequests?: InputRequest[]
  /** The latest questions closed, newest last. */
  closedInputRequests?: ClosedInputRequest[]
  /** The site each file a secure card saved was asked for; `local_browser` `fill` enters it nowhere else. */
  secretSites?: { path: string; site: string }[]
  botOnboarding?: 'pending' | 'active' | 'completed' | 'started'
  /** Answered questions whose agent could not run the answer yet. */
  waitingAnswers?: WaitingAnswer[]
}

/**
 * The site a value saved under `name` is for: the one the open requests with
 * that field name. None when no request asks for it, or two disagree.
 */
export function siteAskedFor(
  conversation: ConversationInputRequests,
  name: string,
): string | undefined {
  const sites = new Set(
    openInputRequests(conversation)
      .filter((request) => request.fields?.some((field) => field.name === name))
      .map((request) => request.site),
  )
  const [site] = sites

  return sites.size === 1 ? site : undefined
}

/** Keeps the site a saved file is for. The latest few are enough: the files expire. */
export async function recordSecretSite(
  sessionId: string,
  userId: string,
  entry: { path: string; site: string },
): Promise<void> {
  await agentConversations().updateOne(
    { sessionId, userId },
    { $push: { secretSites: { $each: [entry], $slice: -60 } } },
  )
}

/** A new question joins the open ones; it never replaces another open request. */
export async function addInputRequest(
  sessionId: string,
  userId: string,
  request: Omit<InputRequest, 'status'>,
): Promise<void> {
  const entry: InputRequest = { ...request, status: 'open' }

  await agentConversations().updateOne(
    { sessionId, userId },
    { $push: { inputRequests: { $each: [entry] } } },
  )
  // The turn usually keeps running, so its end may come long after the question.
  queueWebhookEvents(sessionId, 'session.input_required')
  void wakeConversationLifecycle(sessionId, 'question')
}

/** The agent corrects a request while it is still open; an answered one stays as answered. */
export async function updateInputRequest(
  sessionId: string,
  userId: string,
  id: string,
  {
    optionDetails,
    ...patch
  }: Partial<
    Pick<ExplicitUserDecision, 'question' | 'body' | 'options' | 'multiSelect' | 'questions'>
  > & { optionDetails?: OptionDetail[] | null },
): Promise<boolean> {
  // A card with questions keeps them written out after its body, for older clients.
  if (patch.questions || patch.body !== undefined) {
    const stored = await findInputRequest(sessionId, userId, id)
    const questions = patch.questions ?? stored?.questions

    if (!stored) return false
    if (questions?.length)
      patch = {
        ...patch,
        body: withQuestionsInBody({
          body: patch.body ?? ownBody(stored.body, stored.questions),
          questions,
        }),
      }
  }
  const set = Object.fromEntries(
    Object.entries({
      ...patch,
      ...(optionDetails && { optionDetails }),
      updatedAt: new Date(),
    }).map(([field, value]) => [`inputRequests.$.${field}`, value]),
  )
  const result = await agentConversations().updateOne(
    { sessionId, userId, 'inputRequests.id': id },
    {
      $set: set,
      $inc: { 'inputRequests.$.revision': 1 },
      // Mexerica (MEP-1808): an explanation is about the question as it was. One asked for stays asked.
      $unset: {
        'inputRequests.$.explain.text': '',
        'inputRequests.$.explain.written': '',
        'inputRequests.$.privateClarificationKey': '',
        ...(optionDetails === null && { 'inputRequests.$.optionDetails': '' }),
      },
    },
  )

  return result.matchedCount > 0
}

/** The conversation's open requests, oldest first, but those a queued message answers. */
export async function listOpenInputRequests(
  sessionId: string,
  userId: string,
  answering: ReadonlySet<string> = new Set(),
): Promise<InputRequest[]> {
  const conversation = await agentConversations().findOne(
    { sessionId, userId },
    { projection: { inputRequests: 1 } },
  )

  return conversation ? openInputRequests(conversation, answering) : []
}

/**
 * What a wake from a linked resource or sub-agent thread tells the agent about
 * the open questions it asked about that resource or thread; empty when none.
 */
export function relatedQuestionsNote(
  conversation: ConversationInputRequests,
  ref: string,
  what: string,
): string {
  const related = openInputRequests(conversation).filter((request) => request.about?.includes(ref))

  if (!related.length) return ''
  const list = related
    .map((request) => `- ${request.id}: ${JSON.stringify(request.question)}`)
    .join('\n')

  return `\n\nYour open questions about this ${what}:\n${list}\nIf this answers one or makes it moot, withdraw it with withdraw_user_decision or correct it with update_user_decision.`
}

/** One open request, by its id. */
export async function findInputRequest(
  sessionId: string,
  userId: string,
  id: string,
): Promise<InputRequest | undefined> {
  const conversation = await agentConversations().findOne(
    { sessionId, userId, 'inputRequests.id': id },
    { projection: { 'inputRequests.$': 1 } },
  )

  return conversation?.inputRequests?.[0]
}

function buildResolveFilter(
  sessionId: string,
  userId: string,
  id: string,
  options?: ResolveInputRequestOptions,
): Filter<AgentConversation> {
  if (
    options?.expectedRevision === undefined &&
    !options?.requireUnarchived &&
    !options?.privateTeamId &&
    !options?.privateAnswerFilesTeamId &&
    !options?.activeTopic
  ) {
    return { sessionId, userId, 'inputRequests.id': id }
  }
  const { activeTopic, privateTeamId, privateAnswerFilesTeamId } = options
  const elemMatch: Record<string, unknown> = { ...activeTopic?.request, id, status: 'open' }

  if (options.expectedRevision !== undefined) {
    if (options.expectedRevision === 0) {
      elemMatch.$or = [{ revision: 0 }, { revision: { $exists: false } }]
    } else {
      elemMatch.revision = options.expectedRevision
    }
  }

  if (privateTeamId || privateAnswerFilesTeamId) {
    Object.assign(elemMatch, {
      category: 'preference',
      ...(privateTeamId && { channelId: { $exists: false } }),
      'about.0': { $exists: false },
      'slackMessages.0': { $exists: false },
      slackPublishPending: { $ne: true },
      $and: [{ $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }] }],
    })
  }

  return {
    sessionId,
    userId,
    ...(privateTeamId
      ? {
          teamId: privateTeamId,
          generalAccess: 'none',
          public: { $ne: true },
          botTopicOf: { $exists: false },
          external: { $exists: false },
          webhookId: { $exists: false },
          'guestAgentIds.0': { $exists: false },
          participantIds: { $not: { $elemMatch: { $ne: userId } } },
          'originChannelIds.0': { $exists: false },
        }
      : {}),
    ...(privateAnswerFilesTeamId
      ? privateAnswerConversationFilter(userId, privateAnswerFilesTeamId)
      : {}),
    ...(activeTopic ? { teamId: activeTopic.teamId, botTopicOf: activeTopic.botTopicOf } : {}),
    ...(options.requireUnarchived || privateTeamId || activeTopic
      ? { archivedAt: { $exists: false } }
      : {}),
    'inputRequests.id': id,
    inputRequests: { $elemMatch: elemMatch },
  }
}

/** An answer, dismissal or withdrawal takes the request off the list and returns its closed record. */
export async function resolveInputRequestRecord(
  sessionId: string,
  userId: string,
  id: string,
  options?: ResolveInputRequestOptions,
): Promise<ClosedInputRequest | null> {
  return closeInputRequestRecord(
    buildResolveFilter(sessionId, userId, id, options),
    id,
    'answered',
    undefined,
    undefined,
    options
      ? { resolution: options.resolution, skipSlackReconcile: options.skipSlackReconcile }
      : undefined,
  )
}

/** An answer, dismissal or withdrawal takes the request off the list; false when it was not on it. */
export async function resolveInputRequest(
  sessionId: string,
  userId: string,
  id: string,
  options?: ResolveInputRequestOptions,
): Promise<boolean> {
  return Boolean(await resolveInputRequestRecord(sessionId, userId, id, options))
}

/**
 * The agent withdraws a request it asked, or one `about` its conversation: that
 * conversation acts on the answer, so it may let the approval lapse, though only
 * the asker corrects the card. False when neither has it open.
 */
export async function withdrawInputRequest(
  sessionId: string,
  userId: string,
  id: string,
): Promise<boolean> {
  return closeInputRequest(
    {
      userId,
      'inputRequests.id': id,
      $or: [{ sessionId }, { inputRequests: { $elemMatch: { id, about: sessionId } } }],
    },
    id,
    'withdrawn',
    undefined,
    undefined,
    { resolution: { source: 'mexerica', kind: 'withdrawn' } },
  )
}

/** Withdraws every request past its `expiresAt`, as withdraw_user_decision would. */
export async function withdrawExpiredInputRequests(now = new Date()): Promise<void> {
  await closeInputRequestsWhere(
    { 'inputRequests.expiresAt': { $lte: now } },
    (request) => Boolean(request.expiresAt && request.expiresAt <= now),
    'withdrawn',
    { source: 'mexerica', kind: 'expired' },
  )
}

/**
 * The owner sets an open request aside until `until`, or brings it back with
 * null. The agent is not told. False when it is not open.
 */
export async function snoozeInputRequest(
  sessionId: string,
  userId: string,
  id: string,
  until: Date | null,
): Promise<boolean> {
  const field = 'inputRequests.$.snoozedUntil'
  const result = await agentConversations().updateOne(
    { sessionId, userId, inputRequests: { $elemMatch: { id, status: 'open' } } },
    until ? { $set: { [field]: until } } : { $unset: { [field]: '' } },
  )

  return result.matchedCount > 0
}

/** Marks an open decision as having a Slack publish in flight; false when it is no longer open. */
export async function markInputRequestSlackPublishPending(
  sessionId: string,
  userId: string,
  id: string,
): Promise<boolean> {
  const result = await agentConversations().updateOne(
    { sessionId, userId, inputRequests: { $elemMatch: { id, status: 'open' } } },
    { $set: { 'inputRequests.$.slackPublishPending': true } },
  )

  return result.matchedCount > 0
}

/** Records a Slack message posted for an open decision so closing it reconciles the Slack card. */
export async function recordInputRequestSlackMessage(
  sessionId: string,
  userId: string,
  id: string,
  ref: SlackDecisionMessageRef,
  expectedRevision?: number,
): Promise<boolean> {
  const elemMatch: Record<string, unknown> = { id, status: 'open' }

  if (expectedRevision !== undefined) {
    if (expectedRevision === 0) {
      elemMatch.$or = [{ revision: 0 }, { revision: { $exists: false } }]
    } else {
      elemMatch.revision = expectedRevision
    }
  }
  const result = await agentConversations().updateOne(
    { sessionId, userId, inputRequests: { $elemMatch: elemMatch } },
    { $push: { 'inputRequests.$.slackMessages': ref } },
  )

  if (result.matchedCount > 0) return true
  await recordClosedInputRequestSlackMessage(sessionId, userId, id, ref)

  return false
}

/** Records a Slack message ref on an already-closed decision; false if the closed record no longer exists. */
export async function recordClosedInputRequestSlackMessage(
  sessionId: string,
  userId: string,
  id: string,
  ref: SlackDecisionMessageRef,
): Promise<boolean> {
  const result = await agentConversations().updateOne(
    { sessionId, userId, 'closedInputRequests.id': id },
    { $addToSet: { 'closedInputRequests.$.slackMessages': ref } },
  )

  return result.matchedCount > 0
}

function mergeUniqueSlackRefs(
  ...lists: (readonly SlackDecisionMessageRef[] | undefined)[]
): SlackDecisionMessageRef[] {
  const merged: SlackDecisionMessageRef[] = []
  const seen = new Set<string>()

  for (const list of lists) {
    for (const ref of list ?? []) {
      const key = slackCardKey(ref)

      if (seen.has(key)) continue
      seen.add(key)
      merged.push(ref)
    }
  }

  return merged
}

function buildReopenInputRequestPipeline(request: InputRequest): Document[] {
  const closedRefs = {
    $reduce: {
      input: {
        $filter: {
          input: { $ifNull: ['$closedInputRequests', []] },
          as: 'c',
          cond: { $eq: ['$$c.id', request.id] },
        },
      },
      initialValue: [],
      in: { $concatArrays: ['$$value', { $ifNull: ['$$this.slackMessages', []] }] },
    },
  }
  const mergedRefs = {
    $reduce: {
      input: { $concatArrays: [{ $literal: request.slackMessages ?? [] }, closedRefs] },
      initialValue: [],
      in: {
        $cond: [
          {
            $anyElementTrue: {
              $map: {
                input: '$$value',
                as: 'seen',
                in: {
                  $and: [
                    { $eq: ['$$seen.workspaceId', '$$this.workspaceId'] },
                    { $eq: ['$$seen.channel', '$$this.channel'] },
                    { $eq: ['$$seen.ts', '$$this.ts'] },
                  ],
                },
              },
            },
          },
          '$$value',
          { $concatArrays: ['$$value', ['$$this']] },
        ],
      },
    },
  }
  const restoredEntry = {
    $let: {
      vars: { refs: mergedRefs },
      in: {
        $cond: [
          { $gt: [{ $size: '$$refs' }, 0] },
          { $mergeObjects: [{ $literal: request }, { slackMessages: '$$refs' }] },
          { $literal: request },
        ],
      },
    },
  }

  return [
    {
      $set: {
        inputRequests: { $concatArrays: [{ $ifNull: ['$inputRequests', []] }, [restoredEntry]] },
        closedInputRequests: {
          $filter: {
            input: { $ifNull: ['$closedInputRequests', []] },
            as: 'c',
            cond: { $ne: ['$$c.id', request.id] },
          },
        },
      },
    },
  ]
}

async function enqueueReopenedSlackCardSync(args: {
  sessionId: string
  userId: string
  requestId: string
  teamId?: string
  refs: readonly SlackDecisionMessageRef[]
  session?: ClientSession
}): Promise<void> {
  for (const ref of args.refs) {
    const enqueue = enqueueSlackDecisionReconcileRetry({
      requestId: args.requestId,
      sessionId: args.sessionId,
      ownerUserId: args.userId,
      teamId: ref.teamId ?? args.teamId,
      ref,
      delayMs: 0,
      ...(args.session && { session: args.session }),
    })

    if (args.session) {
      await enqueue
    } else {
      await enqueue.catch((error: unknown) => {
        logError('agent.decision.reopen_slack_enqueue_failed', error, {
          session_id: args.sessionId,
          request_id: args.requestId,
        })
      })
    }
  }
}

function triggerReopenedSlackCardRefresh(args: {
  sessionId: string
  userId: string
  requestId: string
  teamId?: string
  refs: readonly SlackDecisionMessageRef[]
}): void {
  void Promise.resolve()
    .then(() =>
      Promise.all(
        args.refs.map((ref) =>
          slackDecisionCardHooks().refresh({
            sessionId: args.sessionId,
            ownerUserId: args.userId,
            requestId: args.requestId,
            teamId: ref.teamId ?? args.teamId ?? '',
            ref,
          }),
        ),
      ),
    )
    .catch((error: unknown) => {
      logError('agent.decision.reopen_slack_refresh_failed', error, {
        session_id: args.sessionId,
        request_id: args.requestId,
      })
    })
}

/** An answer whose agent could not be told: the question goes back on the list. */
export async function reopenInputRequest(sessionId: string, userId: string, request: InputRequest) {
  const reopened = await runSerializedForRequest(sessionId, request.id, async (lease) => {
    const collection = agentConversations()
    const filter = { sessionId, userId, 'inputRequests.id': { $ne: request.id } }
    const isMongoCollection = (collection as unknown) instanceof Collection
    let mergedRefs: SlackDecisionMessageRef[] = []
    let teamId: string | undefined

    if (isMongoCollection) {
      await ensureSlackDecisionRetryIndexes().catch((error: unknown) => {
        logError('agent.decision.reopen_slack_index_failed', error, {
          session_id: sessionId,
          request_id: request.id,
        })
      })
      const txState = { committed: false }

      await withTransaction(async (session) => {
        mergedRefs = []
        teamId = undefined
        txState.committed = false
        await lease.assertOwnedInSession(session)
        const afterDoc = await collection.findOneAndUpdate(
          filter,
          buildReopenInputRequestPipeline(request),
          { projection: { teamId: 1, inputRequests: 1 }, returnDocument: 'after', session },
        )

        if (!afterDoc) return
        teamId = afterDoc.teamId
        mergedRefs =
          afterDoc.inputRequests?.find((entry) => entry.id === request.id)?.slackMessages ?? []
        if (mergedRefs.length > 0) {
          await enqueueReopenedSlackCardSync({
            sessionId,
            userId,
            requestId: request.id,
            teamId,
            refs: mergedRefs,
            session,
          })
        }
        txState.committed = true
      })
      if (!txState.committed) return null
    } else {
      await lease.assertOwnedInSession()
      const existing =
        typeof collection.findOne === 'function'
          ? await collection.findOne(
              { sessionId, userId },
              { projection: { teamId: 1, closedInputRequests: 1 } },
            )
          : null
      const closedRefs = existing?.closedInputRequests
        ?.filter((entry) => entry.id === request.id)
        .flatMap((entry) => entry.slackMessages ?? [])

      mergedRefs = mergeUniqueSlackRefs(request.slackMessages, closedRefs)
      teamId = existing?.teamId
      const restoredRequest =
        mergedRefs.length > 0 ? { ...request, slackMessages: mergedRefs } : request

      await lease.assertOwnedInSession()
      const result = await collection.updateOne(filter, {
        $push: { inputRequests: { $each: [restoredRequest] } },
        $pull: { closedInputRequests: { id: request.id } },
      })

      if (result.matchedCount === 0) return null
      if (mergedRefs.length > 0) {
        await enqueueReopenedSlackCardSync({
          sessionId,
          userId,
          requestId: request.id,
          teamId,
          refs: mergedRefs,
        })
      }
    }

    return { teamId, mergedRefs }
  })

  if (reopened && reopened.mergedRefs.length > 0) {
    for (const ref of reopened.mergedRefs) resetCardProgress(slackCardKey(ref))
    triggerReopenedSlackCardRefresh({
      sessionId,
      userId,
      requestId: request.id,
      teamId: reopened.teamId,
      refs: reopened.mergedRefs,
    })
  }
}

/** A plan decided anywhere (its card, the Plans page, Slack) is no longer asked about. */
export async function resolvePlanInputRequests(sessionId: string, planId: string): Promise<void> {
  await closeInputRequestsWhere(
    { sessionId, 'inputRequests.planId': planId },
    (request) => request.planId === planId,
    'answered',
    { source: 'mexerica', kind: 'answered' },
  )
}

/** Matches a conversation with any open request. */
export const OPEN_INPUT_REQUEST_FILTER = { 'inputRequests.status': 'open' }

/**
 * Every open request, oldest first. A request a queued message answers
 * (`answering`, from the session queue) waits on no one.
 */
export function openInputRequests(
  conversation: ConversationInputRequests,
  answering: ReadonlySet<string> = new Set(),
): InputRequest[] {
  return (conversation.inputRequests ?? [])
    .filter((request) => request.status === 'open' && !answering.has(request.id))
    .sort((a, b) => new Date(a.askedAt).getTime() - new Date(b.askedAt).getTime())
}

/** Setup preferences stay answerable in chat without becoming work attention. */
export function attentionInputRequests(conversation: ConversationInputRequests): InputRequest[] {
  const settingUp =
    conversation.botOnboarding === 'pending' || conversation.botOnboarding === 'active'

  return openInputRequests(conversation).filter(
    (request) => !settingUp || request.category !== 'preference',
  )
}
