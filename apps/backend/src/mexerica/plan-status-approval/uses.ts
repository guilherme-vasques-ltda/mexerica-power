import { digest, MAX_CONSENT_USES, validConsent } from './ledger'

import type { Receipt } from './ledger'
import type { Audience } from './target'

export function allows(row: Receipt, key: string, request: string, now: number) {
  return (
    row.scopeKey === key &&
    validConsent(row, now) &&
    (row.answer === 'sevenDays' ? row.activeKey === key : row.requestKey === request)
  )
}

export type Turn = Audience & { execution: string }

export const turnKeyOf = ({ teamId, userId, sessionId, botId, execution }: Turn) =>
  digest([teamId, userId, sessionId, botId, execution])
export const requestKeyOf = ({ teamId, userId, sessionId, botId, execution }: Turn, call: string) =>
  digest([teamId, userId, sessionId, botId, execution, call])

/** A use may start once: either new, or reserved for this very call a moment ago. */
export function startable(row: Receipt, request: string, time: number) {
  const use = row.uses.find(({ key }) => key === request)

  if (!use) return row.uses.length < MAX_CONSENT_USES

  return use.startedAt === undefined && time < (use.reservedUntil ?? 0)
}
