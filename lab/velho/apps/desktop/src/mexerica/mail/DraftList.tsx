// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { shortDate, subjectText } from './format'
import { personName } from './model'
import { ListSkeleton } from './parts'
import { useMailDrafts } from './queries'

import type { MailScope } from './client'
import type { DraftState } from '../../../shared/mexerica/mail-contract'

const STATE_TEXT: Record<Exclude<DraftState, 'draft'>, () => string> = {
  sending: () => t('Sending…'),
  uncertain: () => t('May have been sent'),
}

export function DraftList({
  scope,
  openId,
  onOpen,
}: {
  scope: MailScope
  openId: string | undefined
  onOpen: (draftId: string) => void
}) {
  const drafts = useMailDrafts(scope)

  if (drafts.isPending) return <ListSkeleton />
  if (!drafts.data)
    return (
      <div className="space-y-2 p-4" role="status">
        <p className="text-secondary">{t("Drafts didn't load.")}</p>
        <Button size="sm" variant="secondary" onClick={() => void drafts.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!drafts.data.length)
    return (
      <p className="p-4 text-secondary" role="status">
        {t('No drafts.')}
      </p>
    )
  const newest = [...drafts.data].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <h2 className="px-2 pb-2 text-[14px] font-medium text-primary">{t('Drafts|mail')}</h2>
      <ul className="space-y-0.5">
        {newest.map((draft) => (
          <li key={draft.id}>
            <button
              type="button"
              aria-current={openId === draft.id ? 'true' : undefined}
              onClick={() => onOpen(draft.id)}
              className={clsx(
                'w-full cursor-pointer rounded-lg px-2 py-2 text-start outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
                openId === draft.id ? 'bg-state-selected' : 'hover:bg-state-hover',
              )}
            >
              <span className="flex items-baseline gap-2">
                <span dir="auto" className="min-w-0 flex-1 truncate text-[13px] text-primary">
                  {draft.to.map(personName).join(', ') || t('No recipient yet')}
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-tertiary">
                  {shortDate(draft.updatedAt)}
                </span>
              </span>
              <span dir="auto" className="block truncate text-[12.5px] text-secondary">
                {subjectText(draft.subject)}
              </span>
              {draft.state !== 'draft' && (
                <span className="block text-[11px] text-status-warning">
                  {STATE_TEXT[draft.state]()}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
