import { createHmac, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'

import { assertCouncilOffer, inviteDecisionId } from './invites'
import {
  councilChanged,
  councilDisabled,
  councilNotFound,
  councilOrigin,
  councilRoster,
  councilRoute,
  isolationUnavailable,
  secondOpinionUnavailable,
} from './policy'
import { readCouncilSettings } from './store'
import { COUNCIL_BUDGET } from './types'

import type { CouncilConfirmation, CouncilDraft, CouncilParticipant, CouncilScope } from './types'

function previewSignature(
  scope: CouncilScope,
  draft: CouncilDraft,
  pair: CouncilParticipant[],
  routeStamp: string,
) {
  const secret = config.auth.jwtSecret

  if (!secret) return undefined
  const { invite } = draft

  return createHmac('sha256', secret)
    .update('mexerica-berga-council-preview-v2')
    .update(
      JSON.stringify([
        scope.teamId,
        scope.userId,
        draft.originSessionId,
        draft.decisionId,
        draft.locale ?? null,
        [draft.question, draft.options, draft.facts, draft.constraints],
        invite ? [invite.sessionId, invite.questionId, invite.revision] : null,
        routeStamp,
        pair.map(({ botId, name, summary, model }) => [botId, name, summary, model]),
      ]),
    )
    .digest('base64url')
}

async function eligibleDraft(scope: CouncilScope, draft: CouncilDraft) {
  const validOrigin = await councilOrigin(scope, draft.originSessionId)

  if (!validOrigin) throw councilNotFound()
  if (draft.invite) {
    if (draft.decisionId !== inviteDecisionId(draft.invite)) throw councilChanged()
    await assertCouncilOffer(scope, draft.invite)
  } else if (draft.decisionId.startsWith('invite:')) {
    throw councilChanged()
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
      : !route || !config.auth.jwtSecret
        ? 'isolation_unavailable'
        : undefined

  return { route, participants, selectedParticipantIds, selected, reason }
}

export async function previewCouncil(scope: CouncilScope, draft: CouncilDraft) {
  const { participants, selectedParticipantIds, selected, route, reason } = await eligibleDraft(
    scope,
    draft,
  )

  return {
    draft:
      selectedParticipantIds.length === 2
        ? { ...draft, participantIds: selectedParticipantIds }
        : draft,
    participants,
    selectedParticipantIds,
    budget: COUNCIL_BUDGET,
    canStart: !reason,
    ...(route && !reason
      ? { previewToken: previewSignature(scope, draft, selected, route.stamp) }
      : {}),
    reason,
  }
}

export async function admitCouncil(scope: CouncilScope, draft: CouncilConfirmation) {
  const { route, selected, reason } = await eligibleDraft(scope, draft)

  if (reason === 'disabled') throw councilDisabled()
  if (reason === 'second_opinion_unavailable') throw secondOpinionUnavailable()
  if (!route || reason === 'isolation_unavailable') throw isolationUnavailable()
  const expected = previewSignature(scope, draft, selected, route.stamp)
  const received = Buffer.from(draft.previewToken)

  if (expected?.length !== received.length || !timingSafeEqual(Buffer.from(expected), received))
    throw councilChanged()

  return { route, selected }
}
