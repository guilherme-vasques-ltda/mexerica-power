// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Gmail review (MEP-805) for the renderer: list, read and decide the reviews of
// one conversation, as the signed-in account. Only these three routes, with checked
// ids and a decision rebuilt field by field; a decision is never retried.
import {
  checkedDecision,
  parseDecisionOutcome,
  parseReviewList,
  parseReviewState,
  reviewIdOk,
  reviewUnsupported,
} from '../../src/mexerica/gmail-review/contract.ts'
import { call } from '../atlas/client.ts'

const SESSION = /^[^\s/?#\\]{1,200}$/u
const TEAM = /^[a-f0-9]{24}$/u

function base(sessionId: unknown, teamId: unknown): string {
  if (typeof sessionId !== 'string' || !SESSION.test(sessionId)) throw new Error('Invalid chat')
  if (typeof teamId !== 'string' || !TEAM.test(teamId)) throw new Error('Invalid team')

  return `/agent/conversations/${encodeURIComponent(sessionId)}/gmail-reviews`
}

const team = (teamId: string) => `?teamId=${encodeURIComponent(teamId)}&provenanceFooter=1`

/** The pending reviews and recent receipts, or null when this server has no review. */
export async function listGmailReviews(sessionId: string, teamId: string) {
  const route = `${base(sessionId, teamId)}${team(teamId)}`

  try {
    return parseReviewList(await call('GET', route, undefined, { noRedirect: true }))
  } catch (err) {
    if (reviewUnsupported(err)) return null
    throw err
  }
}

export async function readGmailReview(sessionId: string, teamId: string, approvalId: string) {
  if (!reviewIdOk(approvalId)) throw new Error('Invalid review')
  const route = `${base(sessionId, teamId)}/${encodeURIComponent(approvalId)}${team(teamId)}`

  return parseReviewState(await call('GET', route, undefined, { noRedirect: true }))
}

export async function decideGmailReview(
  sessionId: string,
  teamId: string,
  approvalId: string,
  decision: unknown,
) {
  const checked = checkedDecision(decision)

  if (!reviewIdOk(approvalId) || !checked) throw new Error('Invalid decision')
  const route = `${base(sessionId, teamId)}/${encodeURIComponent(approvalId)}/decision${team(teamId)}`
  const outcome = parseDecisionOutcome(
    await call('POST', route, checked, { retry: false, noRedirect: true, timeoutMs: 45_000 }),
  )

  if (outcome?.approvalId !== approvalId) throw new Error('Unexpected answer')

  return outcome
}

export const gmailReviewChannels = {
  'mexerica:gmailReviews': (_e: unknown, sessionId: string, teamId: string) =>
    listGmailReviews(sessionId, teamId),
  'mexerica:gmailReview': (_e: unknown, sessionId: string, teamId: string, approvalId: string) =>
    readGmailReview(sessionId, teamId, approvalId),
  'mexerica:decideGmailReview': (
    _e: unknown,
    sessionId: string,
    teamId: string,
    approvalId: string,
    decision: unknown,
  ) => decideGmailReview(sessionId, teamId, approvalId, decision),
}
