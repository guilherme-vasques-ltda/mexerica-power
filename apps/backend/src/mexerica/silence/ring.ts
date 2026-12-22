// Whether a push may ring for this person now (MEP-1773). A silence that cannot be read never
// swallows a notice.
import { logError } from '@/lib/observability'

import { mayNotifyNow } from '../../../../../packages/notice-rule/src/notice-rule.ts'

import { silencedUntilOf } from './store'

import type { NoticeKind } from '../../../../../packages/notice-rule/src/notice-rule.ts'

export type { NoticeKind } from '../../../../../packages/notice-rule/src/notice-rule.ts'

/** The one question every push sender asks before it rings. */
export type MayRing = (userId: string, kind: NoticeKind) => Promise<boolean>

export const mayRing: MayRing = async (userId, kind) => {
  const now = new Date()
  const silencedUntil = await silencedUntilOf(userId, now).catch((error: unknown) => {
    logError('notice_silence.read_failed', error)

    return null
  })

  return mayNotifyNow({ kind, silencedUntil, now })
}
