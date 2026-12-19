import { ExternalLink, MessageSquare, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { DELIVERABLE_STATUSES } from './contract'
import { KIND_ICONS, folderLabel, kindLabel, statusLabel, statusTextClass } from './labels'

import type { Deliverable, DeliverableStatus } from './contract'

/** The detail page header: type, title, author and the actions the reader can take. */
export function DeliverableHeader({
  item,
  author,
  when,
  busy,
  editing,
  onChangeStatus,
  onEdit,
  onRemove,
  onOpenConversation,
}: {
  item: Deliverable
  author: string
  when: string
  busy: boolean
  editing: boolean
  onChangeStatus: (status: DeliverableStatus) => void
  onEdit: () => void
  onRemove: () => void
  onOpenConversation: (sessionId: string) => void
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const Icon = KIND_ICONS[item.kind]
  const sessionId = item.source.sessionId
  const statusOptions = DELIVERABLE_STATUSES.map((value) => ({
    value,
    label: statusLabel(value),
  }))

  return (
    <>
      <header className="mb-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-secondary">
              <Icon className="size-3.5" aria-hidden />
              {kindLabel(item.kind)}
              {!item.canManage && (
                <span className="ml-1 rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-normal text-tertiary">
                  {t('Read only')}
                </span>
              )}
            </div>
            <h1 className="text-[22px] font-semibold text-main">{item.title}</h1>
          </div>
          {!editing && (
            <div className="flex flex-wrap items-center gap-2">
              {item.canManage ? (
                <>
                  <AppSelect
                    size="sm"
                    className="w-[140px]"
                    value={item.status}
                    ariaLabel={t('Status')}
                    options={statusOptions}
                    disabled={busy}
                    onValueChange={(value) => onChangeStatus(value as DeliverableStatus)}
                  />
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setConfirmingDelete(false)
                      onEdit()
                    }}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                    {t('Edit')}
                  </Button>
                </>
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium ${statusTextClass[item.status]}`}
                >
                  <span className="size-1.5 rounded-full bg-current" aria-hidden />
                  {statusLabel(item.status)}
                </span>
              )}
            </div>
          )}
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-tertiary">
          <span>{author}</span>
          {when && (
            <>
              <span aria-hidden>·</span>
              <span>{when}</span>
            </>
          )}
          {item.folder && (
            <>
              <span aria-hidden>·</span>
              <span>{folderLabel(item.folder)}</span>
            </>
          )}
        </p>
      </header>
      {!editing && (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            {item.link && (
              <a
                href={item.link}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-link hover:underline"
              >
                <ExternalLink className="size-3.5" aria-hidden />
                {t('Open file or page')}
              </a>
            )}
            {sessionId && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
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
                disabled={busy}
                onClick={() => setConfirmingDelete(true)}
              >
                <Trash2 className="size-3.5" aria-hidden />
                {t('Delete')}
              </Button>
            )}
          </div>
          {confirmingDelete && (
            <div className="mb-5 rounded-xl border border-line-control bg-surface-raised p-4">
              <p className="text-[13px] font-medium text-main">{t('Delete this deliverable?')}</p>
              <p className="mt-1 text-[12.5px] text-secondary">
                {t('“{title}” will be removed for everyone who sees this project.', {
                  title: item.title,
                })}
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setConfirmingDelete(false)}
                >
                  {t('Cancel')}
                </Button>
                <Button size="sm" variant="destructive" disabled={busy} onClick={onRemove}>
                  {t('Delete deliverable')}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  )
}
