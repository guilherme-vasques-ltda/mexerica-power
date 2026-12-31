// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button.tsx'
import { locale, t } from '../../i18n/index.ts'
import { useNow } from '../bot-bridge/stateText.ts'

import { oldestLabel, oldestQuestion, waitingQuestions } from './oldest.ts'

import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

/**
 * The question that has waited longest, above the Inbox list. It stays while
 * that question is open, so the list does not jump. Opening is the parent's
 * job: this only names the id.
 */
export function OldestQuestion({
  rows,
  loadedOnly,
  onOpen,
}: {
  rows: readonly InboxQuestion[]
  /** The listing stopped before the last page, so this is not the oldest of all. */
  loadedOnly: boolean
  onOpen: (id: string) => void
}) {
  const now = useNow()
  const waiting = waitingQuestions(rows, now)
  const oldest = oldestQuestion(waiting, now)

  if (waiting.length < 2 || !oldest) return null
  const { request } = oldest
  const titleId = `oldest-question-${request.id}`

  return (
    <div
      data-oldest-question={request.id}
      className="mb-2 flex flex-col gap-1 rounded-[10px] bg-surface-sunken px-2 py-1.5"
    >
      <p className="flex min-w-0 items-center gap-1.5 text-[12px] text-tertiary">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-action-primary" />
        <time dateTime={request.askedAt} className="min-w-0 truncate">
          {oldestLabel(request.askedAt, now, locale, loadedOnly)}
        </time>
      </p>
      <div className="flex min-w-0 items-center gap-2">
        <p id={titleId} className="min-w-0 flex-1 truncate text-start text-[13px] text-main">
          {request.question}
        </p>
        <Button
          type="button"
          variant="secondary"
          size="xs"
          aria-describedby={titleId}
          onClick={() => onOpen(request.id)}
        >
          {t('Open')}
        </Button>
      </div>
    </div>
  )
}
