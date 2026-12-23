import { replyLimitsOf } from './reply-limits'
import { chosenRetentionOf, readSettings, retentionOf, RISK_NOTICE_VERSION } from './settings'

import type { WhatsappNumber } from './numbers'

/**
 * What the app sees of a number: never the session, the QR history or the full number. In host
 * mode it also says whether a retention was picked, since none is applied before that.
 */
export function numberView(number: WhatsappNumber | null, host = false) {
  return {
    state: number?.state ?? 'off',
    maskedNumber: number?.maskedNumber ?? null,
    pairedAt: number?.pairedAt?.toISOString() ?? null,
    settings: {
      ...readSettings(number?.settings),
      retentionDays: retentionOf(number),
      ...(host ? { retentionChosen: chosenRetentionOf(number) !== null } : {}),
      replyLimits: replyLimitsOf(number),
      botReadsHistory: number?.botReadsHistory === true,
    },
    riskAccepted: number?.risk?.version === RISK_NOTICE_VERSION,
    turnRefusal: number?.turnRefusal
      ? { reason: number.turnRefusal.reason, at: number.turnRefusal.at.toISOString() }
      : null,
  }
}
