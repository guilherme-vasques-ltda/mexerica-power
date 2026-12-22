import { formatHistoryTime } from '../../components/agent/panel/conversationMeta.ts'
import { t } from '../../i18n/index.ts'

import type { AgentConversation, AgentConversationsPage } from '../../api'

type Usage = NonNullable<AgentConversationsPage['archivedStorage']>[string]

export function archivedRows(pages: AgentConversationsPage[], userId: string) {
  const rows = new Map<string, { conversation: AgentConversation; usage?: Usage }>()

  for (const page of pages) {
    for (const conversation of page.conversations) {
      const { sessionId } = conversation

      if (rows.has(sessionId)) continue
      const usage =
        conversation.isOwner && conversation.owner?.id === userId
          ? page.archivedStorage?.[sessionId]
          : undefined

      rows.set(sessionId, {
        conversation,
        usage:
          usage &&
          Number.isSafeInteger(usage.bytes) &&
          usage.bytes >= 0 &&
          typeof usage.partial === 'boolean' &&
          (!usage.partial || usage.bytes > 0)
            ? usage
            : undefined,
      })
    }
  }

  return [...rows.values()]
}

export function knownSubtotal(rows: ReturnType<typeof archivedRows>): number | undefined {
  let bytes: number | undefined

  for (const { usage } of rows) {
    if (usage) bytes = (bytes ?? 0) + usage.bytes
  }

  return Number.isSafeInteger(bytes) ? bytes : undefined
}

export function archivedAtLabel(archivedAt: string | undefined): string {
  const elapsed = archivedAt ? formatHistoryTime(archivedAt) : ''

  if (!elapsed) return t('Archived')

  return elapsed === 'now' ? t('Archived just now') : t('Archived {elapsed} ago', { elapsed })
}
