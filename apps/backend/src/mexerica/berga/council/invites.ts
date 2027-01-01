import { createHash } from 'node:crypto'

import { config } from '@/config'
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity'

import { externalLinks, privateAppTask } from '../../internal-audience'
import { sameBoundary } from '../../reserved-bots/boundary'
import { silencedUntilOf } from '../../silence/store'
import { mayInterrupt } from '../brief-policy'
import { readPreferences } from '../brief-store'
import { inFocus } from '../director-gate'
import { readDirector } from '../director-store'
import { openBerga } from '../identity'
import { NOT_BERGA } from '../marker'

import { councilChanged, councilOrigin } from './policy'
import { councilKey, councils, readCouncilSettings } from './store'
import { councilDraft } from './types'

import type { CouncilInvite, CouncilScope } from './types'

type Target = Pick<CouncilInvite, 'sessionId' | 'questionId'>
const dismissals = () =>
  db().collection<CouncilScope & { _id: string; sessionId: string }>(
    'mexerica_berga_council_dismissals',
  )

// Repeated visits, edits to a pending question, and multiple devices share one decision address.
export const inviteDecisionId = ({ sessionId, questionId }: Target) =>
  `invite:${createHash('sha256')
    .update(JSON.stringify([sessionId, questionId]))
    .digest('hex')}`

async function privateTask(scope: CouncilScope, sessionId: string) {
  const task = await agentConversations().findOne(
    {
      ...scope,
      sessionId,
      ...NOT_BERGA,
      generalAccess: 'none',
      avatar: { $exists: false },
      external: { $exists: false },
      kind: { $ne: 'channel' },
      archivedAt: { $exists: false },
      [`memberArchivedAt.${scope.userId}`]: { $exists: false },
      'participantIds.0': { $exists: false },
    },
    {
      projection: {
        sessionId: 1,
        teamId: 1,
        userId: 1,
        archivedAt: 1,
        external: 1,
        avatar: 1,
        kind: 1,
        public: 1,
        webhookId: 1,
        guestAgentIds: 1,
        metadata: 1,
        generalAccess: 1,
        participantIds: 1,
        botTopicOf: 1,
        parentSessionId: 1,
        delegation: 1,
        originChannelIds: 1,
        inputRequests: 1,
        botOnboarding: 1,
        mexericaProjectId: 1,
      },
    },
  )

  return task && privateAppTask(task, { ...scope, sessionId }, await externalLinks([sessionId]))
    ? task
    : null
}

export async function inviteSourceAccessible(
  scope: CouncilScope,
  target: Target,
  originSessionId: string,
) {
  return (
    Boolean(await privateTask(scope, target.sessionId)) &&
    (await sameBoundary(originSessionId, target.sessionId))
  )
}

async function pendingTradeoff(scope: CouncilScope, target: Target, now: Date) {
  const task = await privateTask(scope, target.sessionId)

  if (!task) return null
  const question = attentionInputRequests(task).find(({ id }) => id === target.questionId)

  if (
    question?.category !== 'risk_tradeoff' ||
    question.multiSelect ||
    question.secretName ||
    question.fields?.length ||
    question.credentials?.length ||
    question.providers?.length ||
    question.desktop ||
    question.planId ||
    question.questions?.length ||
    question.files?.length ||
    !question.options ||
    question.options.length < 2 ||
    question.options.length > 5 ||
    (question.expiresAt && question.expiresAt <= now) ||
    (question.snoozedUntil && question.snoozedUntil > now)
  )
    return null

  return { task, question, options: question.options }
}

export async function inviteStillPending(
  scope: CouncilScope,
  invite: CouncilInvite,
  originSessionId: string,
  now: Date,
) {
  const source = await pendingTradeoff(scope, invite, now)

  return (
    Boolean(source && (source.question.revision ?? 0) === invite.revision) &&
    (await sameBoundary(originSessionId, invite.sessionId))
  )
}

const dismissalKey = (scope: CouncilScope, target: Target) =>
  councilKey(scope, target.sessionId, target.questionId)

async function eligibleOffer(scope: CouncilScope, target: Target, now: Date) {
  if (
    !config.mexericaBergaAutopilot.directorEnabled ||
    !(await getTeamMembership(scope.userId, scope.teamId))
  )
    return null
  const [settings, director, brief, source, dismissed, origin, silence] = await Promise.all([
    readCouncilSettings(scope),
    readDirector(scope),
    readPreferences(scope),
    pendingTradeoff(scope, target, now),
    dismissals().findOne({ _id: dismissalKey(scope, target), ...scope }),
    councilOrigin(scope),
    silencedUntilOf(scope.userId, now),
  ])

  if (
    !source ||
    !settings.enabled ||
    dismissed ||
    !director ||
    director.settings.mode === 'off' ||
    !mayInterrupt(brief.preferences, now, silence) ||
    !inFocus(source.task, director.settings.focus) ||
    !(await sameBoundary(origin?.sessionId ?? '', target.sessionId))
  )
    return null

  return { source, origin }
}

export async function readCouncilOffer(scope: CouncilScope, target: Target, now = new Date()) {
  const available = await eligibleOffer(scope, target, now)

  if (!available) return {}
  const { origin, source } = available
  const invite = { ...target, revision: source.question.revision ?? 0 }
  const decisionId = inviteDecisionId(target)
  const request = origin
    ? await councils().findOne({ _id: councilKey(scope, origin.sessionId, decisionId), ...scope })
    : null

  return {
    offer: {
      invite,
      reason: 'risk_tradeoff' as const,
      ...(request ? { requestId: request._id } : {}),
    },
  }
}

export async function prepareCouncilOffer(
  scope: CouncilScope,
  invite: CouncilInvite,
  locale?: string,
) {
  const available = await eligibleOffer(scope, invite, new Date())

  if (!available || (available.source.question.revision ?? 0) !== invite.revision)
    throw councilChanged()
  const {
    origin,
    source: { question, options },
  } = available
  const berga = origin ?? (await openBerga(scope, locale ?? 'en'))
  // The decision body can contain internal attachments or links. Let the person add only the facts
  // they want reviewed. The proposal never reads a transcript.
  const draft = councilDraft.safeParse({
    originSessionId: berga.sessionId,
    decisionId: inviteDecisionId(invite),
    invite,
    question: question.question,
    options,
    facts: [],
    constraints: [],
    locale,
  })

  if (!draft.success) throw councilChanged()

  return draft.data
}

export async function assertCouncilOffer(scope: CouncilScope, invite: CouncilInvite) {
  const available = await eligibleOffer(scope, invite, new Date())

  if (!available || (available.source.question.revision ?? 0) !== invite.revision)
    throw councilChanged()
}

export async function dismissCouncilOffer(scope: CouncilScope, invite: CouncilInvite) {
  if (!(await getTeamMembership(scope.userId, scope.teamId))) throw councilChanged()
  const source = await pendingTradeoff(scope, invite, new Date())

  if (!source || (source.question.revision ?? 0) !== invite.revision) throw councilChanged()
  const { sessionId } = invite

  await dismissals().updateOne(
    { _id: dismissalKey(scope, invite), ...scope },
    { $setOnInsert: { sessionId } },
    { upsert: true },
  )

  return { dismissed: true }
}
