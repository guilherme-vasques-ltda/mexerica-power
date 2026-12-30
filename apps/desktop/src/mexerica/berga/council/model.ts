import type {
  CouncilDraft,
  CouncilRequest,
  CouncilRevision,
  CouncilStatus,
} from '../../../../shared/mexerica/council.ts'

export const isCouncilOpen = (status: CouncilStatus) =>
  status === 'queued' ||
  status === 'running' ||
  status === 'paused' ||
  status === 'awaiting_evidence'

const RECENT_MS = 24 * 60 * 60_000

/** What the chat shows below its messages: work in progress and what still asks for the person. */
export function councilsInChat(requests: CouncilRequest[], now: number) {
  const settled = requests
    .filter(({ status }) => !isCouncilOpen(status))
    .map(({ statusSince }) => Date.parse(statusSince))
  const latest = Math.max(...settled, now - RECENT_MS)

  return requests.filter(
    ({ status, reviewDue, statusSince }) =>
      isCouncilOpen(status) || reviewDue || Date.parse(statusSince) >= latest,
  )
}

export const canReviewCouncil = (request: CouncilRequest) =>
  !isCouncilOpen(request.status) &&
  request.mode === 'standard' &&
  Boolean(request.opinions.a && request.opinions.b)

export function emptyCouncilDraft(originSessionId: string, locale: string): CouncilDraft {
  return {
    originSessionId,
    locale,
    decisionId: crypto.randomUUID(),
    question: '',
    options: ['', ''],
    facts: [],
    constraints: [],
  }
}

const clean = (items: string[]) => items.map((item) => item.trim()).filter(Boolean)

export function normalizeCouncilDraft(draft: CouncilDraft): CouncilDraft {
  return {
    ...draft,
    question: draft.question.trim(),
    options: clean(draft.options),
    facts: clean(draft.facts),
    constraints: clean(draft.constraints),
  }
}

export function validCouncilDraft(draft: CouncilDraft) {
  const { question, options, facts, constraints } = normalizeCouncilDraft(draft)

  return (
    question.length > 0 &&
    question.length <= 1200 &&
    options.length >= 2 &&
    options.length <= 5 &&
    new Set(options).size === options.length &&
    options.every((item) => item.length <= 350) &&
    facts.length <= 10 &&
    facts.every((item) => item.length <= 700) &&
    constraints.length <= 8 &&
    constraints.every((item) => item.length <= 500)
  )
}

export function councilRevision(draft: CouncilDraft): CouncilRevision {
  const { question, options, facts, constraints, participantIds, locale } = draft

  return { question, options, facts, constraints, participantIds, locale }
}

export function draftFromCouncil(request: CouncilRequest, locale: string): CouncilDraft {
  return {
    originSessionId: request.originSessionId,
    decisionId: request.decisionId,
    invite: request.invite,
    question: request.question,
    options: request.options,
    facts: request.facts,
    constraints: request.constraints,
    participantIds: request.participants.map(({ botId }) => botId),
    locale,
  }
}

export type CouncilQuestionRow = { category: string; status: string; id: string; revision?: number }

export function selectedCouncilQuestion(
  current: CouncilQuestionRow[],
  questionId?: string,
): CouncilQuestionRow | undefined {
  const question = questionId ? current.find(({ id }) => id === questionId) : current[0]

  return question?.status === 'open' && question.category === 'risk_tradeoff'
    ? { ...question, revision: question.revision ?? 0 }
    : undefined
}
