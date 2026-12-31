// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'
import { isSnoozed } from '../../lib/agentInputRequests.ts'
import { ago } from '../bot-bridge/connectionState.ts'
import { isToolApprovalRow } from '../../views/inbox/inboxItems.ts'

import type { AgentInputRequest } from '../../api/agent-types.ts'
import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

/**
 * Categories that authorize something instead of asking a question: a risky
 * action, or handing a computer over. A secret, a connection and a risk
 * tradeoff stay questions. An unknown category stays one too, so an older
 * server is not emptied.
 */
const AUTHORIZATION = new Set(['approval', 'computer'])

const askedAt = (request: AgentInputRequest) => Date.parse(request.askedAt)

/** A deadline the server already uses, when this payload still carries one. */
function expired(request: AgentInputRequest, now: number) {
  const at = (request as AgentInputRequest & { expiresAt?: unknown }).expiresAt

  if (typeof at !== 'string') return false
  const time = Date.parse(at)

  return !Number.isNaN(time) && time <= now
}

/**
 * Questions in rows the search already filtered. Tool approvals and
 * authorization categories are out. Snoozed and expired follow the listing.
 * A time that does not parse never wins.
 */
export function waitingQuestions(
  rows: readonly InboxQuestion[],
  now = Date.now(),
): InboxQuestion[] {
  return rows.filter((row) => {
    const { request } = row

    if (isToolApprovalRow(row)) return false
    if (AUTHORIZATION.has(request.category)) return false
    // Absent on an older payload: still a question. A closed one is already settled.
    if (request.status && request.status !== 'open') return false
    if (isSnoozed(request, now) || expired(request, now)) return false

    return !Number.isNaN(askedAt(request))
  })
}

/** The eligible question with the smallest askedAt. A tie goes to the smaller id. */
export function oldestQuestion(
  rows: readonly InboxQuestion[],
  now = Date.now(),
): InboxQuestion | undefined {
  return waitingQuestions(rows, now).reduce<InboxQuestion | undefined>((best, row) => {
    if (!best) return row
    const byTime = askedAt(row.request) - askedAt(best.request)

    if (byTime !== 0) return byTime < 0 ? row : best

    return row.request.id.localeCompare(best.request.id) < 0 ? row : best
  }, undefined)
}

/** The id still among the eligible rows, or none: opening must not fall through to another. */
export function stillListed(
  rows: readonly InboxQuestion[],
  id: string,
  now = Date.now(),
): string | undefined {
  return waitingQuestions(rows, now).some((row) => row.request.id === id) ? id : undefined
}

/** "Oldest · 2 days ago", or only among the loaded rows when the listing stopped early. */
export function oldestLabel(
  askedAtIso: string,
  now: number,
  language: string,
  loadedOnly: boolean,
) {
  const time = ago(askedAtIso, now, language)

  return loadedOnly
    ? t('Oldest of the loaded ones · {time}', { time })
    : t('Oldest · {time}', { time })
}
