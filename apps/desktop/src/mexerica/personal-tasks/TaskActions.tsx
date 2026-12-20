import { Archive, ArchiveRestore, Check, RotateCcw, Trash2 } from 'lucide-react'

import { t } from '../../i18n'

import type { Item } from './contract'

type Toggle = 'item.complete' | 'item.reopen' | 'item.archive' | 'item.unarchive'

/** The two actions that finish the edit: complete or reopen, and save. */
export function TaskFooter({
  item,
  blocked,
  dirty,
  toggle,
}: {
  item?: Item
  blocked: boolean
  dirty: boolean
  toggle: (kind: Toggle) => void
}) {
  return (
    <>
      {item && !item.archivedAt && (
        <button
          className="personal-task-secondary"
          type="button"
          disabled={blocked || dirty}
          onClick={() => toggle(item.completedAt ? 'item.reopen' : 'item.complete')}
        >
          {item.completedAt ? <RotateCcw size={15} aria-hidden /> : <Check size={15} aria-hidden />}
          {item.completedAt ? t('Reopen') : t('Mark as done')}
        </button>
      )}
      <button className="personal-task-primary" disabled={blocked} type="submit">
        {t('Save')}
      </button>
    </>
  )
}

/** Archive and delete, kept away from save so neither is pressed by habit. */
export function TaskAside({
  item,
  blocked,
  dirty,
  archives,
  toggle,
  remove,
}: {
  item: Item
  blocked: boolean
  dirty: boolean
  archives: boolean
  toggle: (kind: Toggle) => void
  remove: (item: Item) => void
}) {
  return (
    <div className="personal-task-aside">
      {archives && (
        <button
          type="button"
          disabled={blocked || dirty}
          onClick={() => toggle(item.archivedAt ? 'item.unarchive' : 'item.archive')}
        >
          {item.archivedAt ? (
            <ArchiveRestore size={15} aria-hidden />
          ) : (
            <Archive size={15} aria-hidden />
          )}
          {item.archivedAt ? t('Restore from archive') : t('Archive')}
        </button>
      )}
      <button
        className="personal-task-danger"
        type="button"
        disabled={blocked}
        onClick={() => remove(item)}
      >
        <Trash2 size={15} aria-hidden />
        {t('Delete task')}
      </button>
    </div>
  )
}
