import { isOpen } from './store'
import { COUNCIL_BUDGET } from './types'

import type { CouncilDocument, CouncilRequest, CouncilRound, CouncilStage } from './types'

export const stagesOf = (round: CouncilRound): CouncilStage[] =>
  round.mode === 'review'
    ? ['opinion_a', 'opinion_b', 'critic', 'reply_a', 'reply_b', 'judge']
    : ['opinion_a', 'opinion_b', 'critic', 'judge']

function present(round: CouncilRound, stage: CouncilStage) {
  switch (stage) {
    case 'opinion_a':
      return round.opinions.a
    case 'opinion_b':
      return round.opinions.b
    case 'critic':
      return round.critique
    case 'reply_a':
      return round.replies?.a
    case 'reply_b':
      return round.replies?.b
    case 'judge':
      return round.result
  }
}

const hasTwo = (round: CouncilRound) => Boolean(round.opinions.a && round.opinions.b)

export function nextCouncilStage(round: CouncilRound) {
  if (round.attempts.length >= COUNCIL_BUDGET.maxCalls) return undefined
  const planned =
    round.mode === 'review' ? (['reply_a', 'reply_b', 'judge'] as const) : stagesOf(round)

  return planned.find((stage) => {
    if (present(round, stage) || round.attempts.includes(stage)) return false

    return stage === 'opinion_a' || stage === 'opinion_b' || hasTwo(round)
  })
}

export function settleCouncilRound(round: CouncilRound, at: Date): CouncilRound {
  const hasOpinion = round.opinions.a || round.opinions.b
  const status = stagesOf(round).every((stage) => present(round, stage))
    ? 'completed'
    : hasOpinion
      ? 'partial'
      : 'failed'

  return {
    ...round,
    status,
    statusSince: at,
    interruptionUnconfirmed: round.interruptionUnconfirmed || Boolean(round.claim),
    claim: undefined,
  }
}

export const expiredCouncilRound = (round: CouncilRound): CouncilRound => ({
  ...round,
  status: 'expired',
  statusSince: round.deadlineAt,
  interruptionUnconfirmed: round.interruptionUnconfirmed || Boolean(round.claim),
  claim: undefined,
})

export const stoppedCouncilRound = (round: CouncilRound, at: Date): CouncilRound => ({
  ...round,
  status: 'stopped',
  statusSince: at,
  interruptionUnconfirmed: round.interruptionUnconfirmed || Boolean(round.claim),
  claim: undefined,
})

export function councilView(doc: CouncilDocument, round = doc.current): CouncilRequest {
  const {
    version,
    mode,
    status,
    participants,
    critique,
    replies,
    result,
    evidence,
    interruptionUnconfirmed,
  } = round
  const { question, options, facts, constraints } = round.draft

  return {
    id: doc._id,
    originSessionId: doc.originSessionId,
    decisionId: doc.decisionId,
    invite: doc.invite ?? undefined,
    version,
    mode,
    status,
    question,
    options,
    facts,
    constraints,
    participants,
    // A still-open first round may show its progress, but never a lone opinion.
    opinions: hasTwo(round) || !isOpen(round) ? round.opinions : {},
    critique,
    replies,
    result,
    evidence,
    interruptionUnconfirmed,
    budget: COUNCIL_BUDGET,
    reviewBudget: COUNCIL_BUDGET,
    callsUsed: round.attempts.length,
    createdAt: round.createdAt.toISOString(),
    statusSince: round.statusSince.toISOString(),
    deadlineAt: round.deadlineAt.toISOString(),
    stage: round.claim?.stage,
    missing: stagesOf(round).filter((stage) => !present(round, stage)),
    sharedModel: participants.length === 2 && participants[0]?.model === participants[1]?.model,
  }
}
