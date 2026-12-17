// Mexerica (MEP-958): a follow-up with an end date says so once, in its own conversation,
// when the hourly sweep turns it off. Only the sweep that made that transition calls this.
import { config } from '@/config'
import { appendConversationMessages } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-system-sender'
import { logError, logEvent } from '@/lib/observability'
import { clean } from '@/mexerica/chat-settings/catalog-base'

import { accountLanguage, fillTemplate, pushTemplate } from './push-copy'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

export type FollowUpEndDeps = {
  append: typeof appendConversationMessages
  language: (userId: string) => Promise<string>
}

const defaultDeps: FollowUpEndDeps = {
  append: (data) => appendConversationMessages(data),
  language: (userId) => accountLanguage(userId),
}

const DATE: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
}

/** The end date in the owner's language and the Trigger's time zone, UTC when it has none. */
export function endDate(at: Date, language: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(language, { ...DATE, timeZone: timeZone ?? 'UTC' }).format(at)
  } catch {
    return new Intl.DateTimeFormat('en', { ...DATE, timeZone: 'UTC' }).format(at)
  }
}

/** One note in the Trigger's own conversation; never throws, so the sweep goes on. */
export async function noteFollowUpEnded(
  trigger: AgentTrigger,
  deps: FollowUpEndDeps = defaultDeps,
): Promise<void> {
  const { _id, expiresAt, targetSessionId, teamId, userId } = trigger

  if (!config.mexericaFollowUpEndNote || !_id || !expiresAt || !targetSessionId || !teamId) return
  const triggerId = _id.toHexString()

  try {
    const language = await deps.language(userId)
    const text = fillTemplate(pushTemplate(language, 'triggerEndedNote'), {
      name: clean(trigger.name.replace(/[<>"'“”‘’«»「」]/gu, '').replace(/\s+/gu, ' '), 80),
      date: endDate(expiresAt, language, trigger.timeZone),
    })
    const posted = await deps.append({
      sessionId: targetSessionId,
      userId,
      teamId,
      messages: [
        {
          id: `trigger-ended:${triggerId}:${String(expiresAt.getTime())}`,
          role: 'user',
          parts: [{ type: 'text', text }],
          metadata: systemSender('nuphos', 'Nuphos'),
        },
      ],
      requireConversation: { teamId, archivedAt: { $exists: false } },
    })

    logEvent('info', 'mexerica.trigger.end_note', { trigger_id: triggerId, posted })
  } catch (error) {
    logError('mexerica.trigger.end_note_failed', error, { trigger_id: triggerId })
  }
}
