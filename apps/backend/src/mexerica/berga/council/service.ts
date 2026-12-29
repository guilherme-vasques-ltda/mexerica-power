import { MongoServerError } from 'mongodb'

import { assertCouncilOffer, inviteDecisionId, inviteSourceAccessible } from './invites'
import {
  actionUnavailable,
  councilChanged,
  councilDisabled,
  councilNotFound,
  councilOrigin,
  councilRoster,
  councilRoute,
  isolationUnavailable,
  secondOpinionUnavailable,
} from './policy'
import { watchState } from '../decision/watch'
import { councilView, expiredCouncilRound, stoppedCouncilRound } from './round'
import {
  councilKey,
  councils,
  documentKey,
  isOpen,
  readCouncilSettings,
  writeCouncilSettings,
} from './store'
import { COUNCIL_BUDGET, OPEN_STATUSES } from './types'

import type {
  CouncilDocument,
  CouncilDraft,
  CouncilParticipant,
  CouncilRound,
  CouncilScope,
} from './types'

const HISTORY_LIMIT = 12
const REQUEST_LIST_LIMIT = 50
export { readCouncilSettings }

export async function updateCouncilSettings(
  scope: CouncilScope,
  enabled: boolean,
  stopOpen = false,
) {
  const cutoff = !enabled && stopOpen ? new Date() : undefined
  const settings = await writeCouncilSettings(scope, enabled, cutoff)
  if (cutoff) {
    await councils().updateMany(
      {
        ...scope,
        'current.status': { $in: [...OPEN_STATUSES] },
        'current.createdAt': { $lte: cutoff },
      },
      [
        {
          $set: {
            'current.status': 'stopped',
            'current.statusSince': cutoff,
            'current.interruptionUnconfirmed': {
              $or: [
                '$current.interruptionUnconfirmed',
                { $ne: [{ $ifNull: ['$current.claim', null] }, null] },
              ],
            },
            sequence: { $add: ['$sequence', 1] },
          },
        },
        { $unset: 'current.claim' },
      ],
    )
  }

  return settings
}

async function eligibleDraft(scope: CouncilScope, draft: CouncilDraft) {
  const validOrigin = await councilOrigin(scope, draft.originSessionId)
  if (!validOrigin) throw councilNotFound()
  if (draft.invite) {
    if (draft.decisionId !== inviteDecisionId(draft.invite)) throw councilChanged()
    await assertCouncilOffer(scope, draft.invite)
  }
  const [settings, route] = await Promise.all([readCouncilSettings(scope), councilRoute(scope)])
  const participants = await councilRoster(
    scope,
    draft.originSessionId,
    route?.model ?? '',
    draft.locale,
  )
  const selectedParticipantIds =
    draft.participantIds ?? participants.slice(0, 2).map(({ botId }) => botId)
  const selected = selectedParticipantIds.flatMap((id) => {
    const matched = participants.find(({ botId }) => botId === id)

    return matched ? [matched] : []
  })
  const reason = !settings.enabled
    ? 'disabled'
    : selected.length !== 2
      ? 'second_opinion_unavailable'
      : !route
        ? 'isolation_unavailable'
        : undefined

  return { route, participants, selectedParticipantIds, selected, reason }
}

export async function previewCouncil(scope: CouncilScope, draft: CouncilDraft) {
  const { participants, selectedParticipantIds, reason } = await eligibleDraft(scope, draft)

  return {
    draft:
      selectedParticipantIds.length === 2
        ? { ...draft, participantIds: selectedParticipantIds }
        : draft,
    participants,
    selectedParticipantIds,
    budget: COUNCIL_BUDGET,
    canStart: !reason,
    reason,
  }
}

async function admitCouncil(scope: CouncilScope, draft: CouncilDraft) {
  const { route, selected, reason } = await eligibleDraft(scope, draft)
  if (reason === 'disabled') throw councilDisabled()
  if (reason === 'second_opinion_unavailable') throw secondOpinionUnavailable()
  if (!route) throw isolationUnavailable()

  return { route, selected }
}

export function roundStart(version: number, now: Date) {
  return {
    version,
    createdAt: now,
    statusSince: now,
    deadlineAt: new Date(now.getTime() + COUNCIL_BUDGET.durationMs),
    attempts: [],
    interruptionUnconfirmed: false,
  }
}

function standardRound(
  draft: CouncilDraft,
  participants: CouncilParticipant[],
  routeId: string,
  version: number,
  now: Date,
): CouncilRound {
  const { question, options, facts, constraints, locale } = draft

  return {
    ...roundStart(version, now),
    mode: 'standard',
    status: 'queued',
    draft: { question, options, facts, constraints, locale },
    participants,
    routeId,
    opinions: {},
  }
}

const displayRound = (round: CouncilRound) =>
  isOpen(round) && round.deadlineAt <= new Date() ? expiredCouncilRound(round) : round

export async function accessCouncilDocument(scope: CouncilScope, id: string) {
  const doc = await councils().findOne({ _id: id, ...scope })
  if (!doc || !(await councilOrigin(scope, doc.originSessionId))) throw councilNotFound()
  if (doc.invite && !(await inviteSourceAccessible(scope, doc.invite, doc.originSessionId)))
    throw councilNotFound()

  return doc
}

export async function getCouncil(scope: CouncilScope, id: string, version?: number) {
  const doc = await accessCouncilDocument(scope, id)
  const round =
    version === undefined || version === doc.current.version
      ? doc.current
      : doc.previous.find((prior) => prior.version === version)
  if (!round) throw councilNotFound()

  return journalView(doc, round)
}

async function journalView(doc: CouncilDocument, round: CouncilRound) {
  const view = councilView(doc, displayRound(round))
  if (round.version !== doc.current.version || !doc.journal?.watch?.seenAt) return view

  return { ...view, reviewDue: (await watchState(doc, new Date())) === 'ready' }
}

export async function listCouncils(scope: CouncilScope, originSessionId?: string) {
  const origin = await councilOrigin(scope, originSessionId)
  if (!origin) return { requests: [] }
  const filter = { ...scope, originSessionId: origin.sessionId }
  const priority = await councils()
    .find({
      ...filter,
      $or: [
        { 'current.status': { $in: [...OPEN_STATUSES] } },
        {
          'journal.watch.seenAt': { $exists: true },
          'journal.watch.until': { $gt: new Date() },
          'journal.watch.unavailable': { $ne: true },
        },
      ],
    })
    .sort({ 'current.createdAt': -1 })
    .toArray()
  const recent = await councils()
    .find(filter)
    .sort({ 'current.createdAt': -1, _id: 1 })
    .limit(REQUEST_LIST_LIMIT)
    .toArray()
  const docs = [...new Map([...priority, ...recent].map((doc) => [doc._id, doc])).values()]
  const permitted = await Promise.all(
    docs.map(async (doc) =>
      !doc.invite || (await inviteSourceAccessible(scope, doc.invite, doc.originSessionId))
        ? doc
        : null,
    ),
  )

  return {
    requests: await Promise.all(
      permitted.flatMap((doc) => (doc ? [journalView(doc, doc.current)] : [])),
    ),
  }
}

export async function confirmCouncil(scope: CouncilScope, draft: CouncilDraft) {
  if (draft.invite && draft.decisionId !== inviteDecisionId(draft.invite)) throw councilChanged()
  const { originSessionId, decisionId, invite } = draft
  const id = councilKey(scope, originSessionId, decisionId)
  const existing = await councils().findOne({ ...scope, _id: id })
  if (existing) return getCouncil(scope, id)

  const confirmedAt = new Date()
  const { route, selected } = await admitCouncil(scope, draft)
  const doc: CouncilDocument = {
    ...scope,
    _id: id,
    invite,
    originSessionId,
    decisionId,
    sequence: 0,
    participantBotIds: selected.map(({ botId }) => botId),
    current: standardRound(draft, selected, route.id, 1, confirmedAt),
    previous: [],
  }
  try {
    await councils().insertOne(doc)
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error

    return getCouncil(scope, id)
  }

  return councilView(doc)
}

export async function replaceCouncilRound(doc: CouncilDocument, current: CouncilRound) {
  const scope = { teamId: doc.teamId, userId: doc.userId }
  let source = doc
  for (let attempt = 0; attempt < 8; attempt++) {
    if (source.current.version !== doc.current.version) throw councilChanged()
    const old = displayRound(source.current)
    const previous = [
      ...source.previous.slice(1 - HISTORY_LIMIT),
      isOpen(old) ? stoppedCouncilRound(old, current.createdAt) : old,
    ]
    const participantBotIds = [
      ...new Set(
        [...previous, current].flatMap((round) => round.participants.map(({ botId }) => botId)),
      ),
    ]
    const saved = await councils().findOneAndUpdate(
      documentKey(source),
      { $set: { current, previous, participantBotIds }, $inc: { sequence: 1 } },
      { returnDocument: 'after' },
    )
    if (saved) return councilView(saved)
    source = await accessCouncilDocument(scope, doc._id)
  }
  throw councilChanged()
}

export async function reviseCouncil(
  scope: CouncilScope,
  id: string,
  version: number,
  briefing: Omit<CouncilDraft, 'originSessionId' | 'decisionId' | 'invite'>,
) {
  const doc = await accessCouncilDocument(scope, id)
  if (doc.current.version !== version) throw councilChanged()
  if (version >= Number.MAX_SAFE_INTEGER) throw actionUnavailable()
  const { originSessionId, decisionId } = doc
  const draft = { ...briefing, originSessionId, decisionId, invite: doc.invite }
  const confirmedAt = new Date()
  const { route, selected } = await admitCouncil(scope, draft)

  return replaceCouncilRound(
    doc,
    standardRound(draft, selected, route.id, version + 1, confirmedAt),
  )
}
