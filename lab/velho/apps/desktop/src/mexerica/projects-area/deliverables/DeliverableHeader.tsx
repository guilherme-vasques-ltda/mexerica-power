import { ExternalLink, MessageSquare, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { api } from '../../../api'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { isWebLink } from './contract'
import { KIND_ICONS, kindLabel, statusOptions } from './labels'
import { StatusBadge } from './StatusBadge'

import type { Deliverable, DeliverableStatus } from './contract'
import type { ReactNode } from 'react'

/** The detail page header: title, what it is and who left it, and the actions the reader can take. */
export function DeliverableHeader({
  item,
  author,
  when,
  busy,
  trash = false,
  onChangeStatus,
  onEdit,
  onRemove,
  onOpenConversation,
  summaryAction,
}: {
  item: Deliverable
  author: string
  when: string
  busy: boolean
  /** The server keeps a trash, so a deletion can be undone there. */
  trash?: boolean
  onChangeStatus: (status: DeliverableStatus) => void
  onEdit: () => void
  onRemove: () => void
  onOpenConversation: (sessionId: string) => void
  summaryAction?: ReactNode
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const Icon = KIND_ICONS[item.kind]
  const sessionId = item.source.sessionId
  const link = item.link && isWebLink(item.link) ? item.link : null
  const locked = busy || confirmingDelete
  const meta = [
    author,
    when,
    item.folder ? t('Folder: {folder}', { folder: item.folder }) : '',
  ].filter(Boolean)

  return (
    <>
      <header className="mb-5 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="min-w-0 text-[22px] font-semibold text-main">{item.title}</h1>
          {item.canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-tertiary">{t('Status|deliverable')}</span>
              <AppSelect
                size="sm"
                className="w-[140px]"
                value={item.status}
                ariaLabel={t('Status|deliverable')}
                options={statusOptions()}
                disabled={locked}
                onValueChange={(value) => onChangeStatus(value as DeliverableStatus)}
              />
              <Button size="sm" disabled={locked} onClick={onEdit}>
                <Pencil className="size-3.5" aria-hidden />
                {t('Edit')}
              </Button>
            </div>
          )}
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-tertiary">
          <span className="inline-flex items-center gap-1.5 text-secondary">
            <Icon className="size-3.5" aria-hidden />
            {kindLabel(item.kind)}
          </span>
          {!item.canManage && (
            <>
              <StatusBadge status={item.status} />
              <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px]">
                {t('Read only')}
              </span>
            </>
          )}
          {meta.map((part) => (
            <span key={part} className="contents">
              <span aria-hidden>·</span>
              <span>{part}</span>
            </span>
          ))}
        </p>
      </header>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {summaryAction}
        {link && (
          <span className="inline-flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={confirmingDelete}
              onClick={() => void api.appOpenExternal(link)}
            >
              <ExternalLink className="size-3.5" aria-hidden />
              {t('Open file or page')}
            </Button>
            <span className="text-[12px] text-tertiary">{new URL(link).hostname}</span>
          </span>
        )}
        {sessionId && (
          <Button
            size="sm"
            variant="secondary"
            disabled={locked}
            onClick={() => onOpenConversation(sessionId)}
          >
            <MessageSquare className="size-3.5" aria-hidden />
            {t('Open source conversation')}
          </Button>
        )}
        {item.canManage && (
          <Button
            size="sm"
            variant="ghost"
            disabled={locked}
            onClick={() => setConfirmingDelete(true)}
          >
            <Trash2 className="size-3.5" aria-hidden />
            {t('Delete|deliverable')}
          </Button>
        )}
      </div>
      {confirmingDelete && (
        <DeleteConfirm
          title={item.title}
          busy={busy}
          trash={trash}
          onCancel={() => setConfirmingDelete(false)}
          onRemove={onRemove}
        />
      )}
    </>
  )
}

function DeleteConfirm({
  title,
  busy,
  trash,
  onCancel,
  onRemove,
}: {
  title: string
  busy: boolean
  trash: boolean
  onCancel: () => void
  onRemove: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const headingId = useId()

  useEffect(() => ref.current?.focus(), [])

  return (
    <div
      ref={ref}
      role="alertdialog"
      aria-labelledby={headingId}
      tabIndex={-1}
      className="mb-5 rounded-xl border border-line-control bg-surface-raised p-4 outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
    >
      <p id={headingId} className="text-[13px] font-medium text-main">
        {t('Delete this deliverable?')}
      </p>
      <p className="mt-1 text-[12.5px] text-secondary">
        {trash
          ? t(
              '“{title}” goes to the project trash, with its comments and versions. It can be restored there for 30 days.',
              { title },
            )
          : t(
              '“{title}” will be deleted for everyone who sees this project. This cannot be undone.',
              { title },
            )}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="sm" variant="destructive" disabled={busy} onClick={onRemove}>
          {t('Delete deliverable')}
        </Button>
      </div>
    </div>
  )
}
