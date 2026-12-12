import { Inbox } from 'lucide-react'

import { SearchResultRow } from '../../components/session-search/SearchResultRow'
import { GroupLabel } from '../../components/session-search/searchResultParts'
import { t } from '../../i18n'

import type { InboxQuestion } from '../../views/inbox/inboxItems'

/** The Inbox group of the unified search; its rows come after the Bots and Tasks (`first`). */
export function InboxResults({
  listId,
  questions,
  first,
  selectedIndex,
  query,
  onSelect,
  onOpen,
}: {
  listId: string
  questions: InboxQuestion[]
  first: number
  selectedIndex: number
  query: string
  onSelect: (at: number) => void
  onOpen: (question: InboxQuestion, at: number) => void
}) {
  if (questions.length === 0) return null

  return (
    <>
      <GroupLabel text={t('Inbox')} />
      {questions.map((question, index) => {
        const at = first + index

        return (
          <SearchResultRow
            key={question.request.id}
            id={`${listId}-${String(at)}`}
            title={question.request.question}
            meta={question.conversation.title || t('Untitled task')}
            query={query}
            selected={at === selectedIndex}
            avatar={
              <span className="flex size-6 shrink-0 items-center justify-center text-tertiary">
                <Inbox size={18} strokeWidth={1.8} aria-hidden />
              </span>
            }
            action={t('Open')}
            onSelect={() => onSelect(at)}
            onOpen={() => onOpen(question, at)}
          />
        )
      })}
    </>
  )
}
