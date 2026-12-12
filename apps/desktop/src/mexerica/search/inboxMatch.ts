import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

/** The text as a person reads it for a search: without accents, spaces around it or capitals. */
export const foldForSearch = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()

/**
 * The Inbox's open questions a search finds: those whose question, details or conversation title
 * hold it, whatever the accents or capitals ("acao" finds "Ação"). With no query, none: the
 * unified search lists what the person typed for, never the whole Inbox.
 */
export function matchInbox(rows: readonly InboxQuestion[], query: string): InboxQuestion[] {
  const needle = foldForSearch(query)

  if (!needle) return []

  return rows.filter(({ conversation, request }) =>
    [request.question, request.body, conversation.title].some((text) =>
      foldForSearch(text ?? '').includes(needle),
    ),
  )
}
