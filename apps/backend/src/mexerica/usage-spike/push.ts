// The day's notice on the phone, for a person whose Desktop did not tell it first (MEP-1775). It
// takes the same turn as the Desktop, so there is one notice a day whatever the devices.
import { getTeamMembership } from '@/lib/identity'
import { createNoticePush } from '@/mexerica/notice-push'
import { fillTemplate, pushTemplate } from '@/mexerica/push-copy'

import { mayNotifyNow } from '../../../../../packages/notice-rule/src/notice-rule.ts'
import { silencedUntilOf } from '../silence/store'

import { claimNotice } from './store'
import { readTopConversation } from './usage'

import type { StoredNotice } from './store'
import type { TopConversation } from './usage'
import type { NoticePushDeps } from '@/mexerica/notice-push'

/** The Android app shows this `kind` as the notice of unusual use; an older one shows nothing. */
export const USAGE_SPIKE_PUSH_KIND = 'mexerica-usage-spike'

export function usageSpikeAlert(
  notice: Pick<StoredNotice, 'unit' | 'multiple'>,
  conversation: TopConversation | null,
  language: string | null,
) {
  const say = (name: string) => pushTemplate(language, name)
  // Guarani has no number format of its own here; it follows Paraguay's.
  const multiple = new Intl.NumberFormat([language ?? 'en', 'es-PY'], {
    maximumFractionDigits: 1,
  }).format(notice.multiple)

  return {
    title: fillTemplate(say('usageSpikeTitle'), { multiple }),
    body: [
      conversation && fillTemplate(say('usageSpikeConversation'), { title: conversation.title }),
      say(notice.unit === 'cost' ? 'usageSpikeEstimate' : 'usageSpikeVolume'),
    ]
      .filter(Boolean)
      .join(' '),
  }
}

export function createUsageSpikePush(deps?: NoticePushDeps) {
  const push = createNoticePush(deps)

  return async (userId: string, notice: StoredNotice, timeZone: string, now: Date) => {
    const { teamId, day, unit } = notice
    const member = await getTeamMembership(userId, teamId)

    if (!member) return
    const conversation = await readTopConversation(
      { userId, teamId, timeZone, teamRole: member.role },
      unit,
      now,
    )

    await push(userId, {
      kind: USAGE_SPIKE_PUSH_KIND,
      about: 'other',
      teamId,
      key: `usage-spike:${day}`,
      alert: (language) => usageSpikeAlert(notice, conversation, language),
      ...(conversation
        ? {
            sessionId: conversation.sessionId,
            // Not `sessionId`: an older Android app would show it as a reply in that chat.
            data: { conversationId: conversation.sessionId },
          }
        : {}),
      // A silenced notice is not told later either; the Usage page keeps it.
      claim: async () =>
        (await claimNotice(userId, teamId, day)) &&
        mayNotifyNow({ kind: 'other', silencedUntil: await silencedUntilOf(userId, now), now }),
    })
  }
}

let sender: ReturnType<typeof createUsageSpikePush> | null = null

export const pushUsageSpike: ReturnType<typeof createUsageSpikePush> = (...args) => {
  sender ??= createUsageSpikePush()

  return sender(...args)
}
