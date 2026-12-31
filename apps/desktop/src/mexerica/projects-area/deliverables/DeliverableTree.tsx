import { ChevronRight, Folder, Minus } from 'lucide-react'

import { Checkbox } from '../../../components/ui/checkbox'
import { t } from '../../../i18n'

import { KIND_ICONS, authorName, folderLabel, kindLabel, updatedLabel } from './labels'
import { byLastChange, byTitle, changedAt } from './listView'
import { StatusBadge } from './StatusBadge'

import type { DeliverableSummary } from './contract'
import type { DeliverableOrder } from './listView'
import type { ReactNode } from 'react'
import type { TeamMember } from '../../../types/team'

function byFolder(items: DeliverableSummary[]) {
  const folders = new Map<string, DeliverableSummary[]>()

  for (const item of items) {
    const list = folders.get(item.folder) ?? []

    list.push(item)
    folders.set(item.folder, list)
  }

  return [...folders.entries()]
    .sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
    .map(([folder, list]) => ({
      folder,
      items: list.toSorted(byTitle),
    }))
}

type RowProps = {
  currentUserId: string
  members: TeamMember[]
  onOpen: (id: string) => void
  selected: ReadonlySet<string>
  onSelect: (ids: string[], on: boolean) => void
  /** A secondary action beside the row, when its conversation offers a delivery summary. */
  actionFor: (item: DeliverableSummary) => ReactNode
}

const listClass = 'overflow-hidden rounded-xl border border-line-control bg-surface-sheet'

/** Every deliverable, each row opening its page: grouped by folder, or in one list with the
 *  newest change first. */
export function DeliverableTree({
  items,
  order,
  ...row
}: RowProps & { items: DeliverableSummary[]; order: DeliverableOrder }) {
  if (order === 'recent')
    return (
      <ul aria-label={t('Deliverables')} className={listClass}>
        {items.toSorted(byLastChange).map((item, index) => (
          <DeliverableRow key={item.id} item={item} first={index === 0} showFolder {...row} />
        ))}
      </ul>
    )

  return (
    <div className="space-y-6">
      {byFolder(items).map(({ folder, items: rows }) => (
        <section key={folder || 'root'} aria-label={folderLabel(folder)}>
          <h2 className="mb-2 flex items-center gap-1.5 pl-[17px] text-[12px] font-semibold text-secondary">
            <FolderCheckbox
              folder={folder}
              ids={rows.map((item) => item.id)}
              selected={row.selected}
              onSelect={row.onSelect}
            />
            <Folder className="size-3.5 text-tertiary" aria-hidden />
            <span className="min-w-0 truncate">{folderLabel(folder)}</span>
            <span className="font-normal tabular-nums text-tertiary">{rows.length}</span>
          </h2>
          <ul className={listClass}>
            {rows.map((item, index) => (
              <DeliverableRow key={item.id} item={item} first={index === 0} {...row} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function DeliverableRow({
  item,
  first,
  showFolder = false,
  currentUserId,
  members,
  onOpen,
  selected,
  onSelect,
  actionFor,
}: RowProps & { item: DeliverableSummary; first: boolean; showFolder?: boolean }) {
  const Icon = KIND_ICONS[item.kind]
  const author = authorName(item.source, currentUserId, members)
  const when = updatedLabel(changedAt(item))
  const action = actionFor(item)

  return (
    <li className={`flex items-center${first ? '' : ' border-t border-line-control/60'}`}>
      <span className="flex items-center self-stretch pl-4">
        <Checkbox
          checked={selected.has(item.id)}
          aria-label={t('Select {name}', { name: item.title })}
          onCheckedChange={(on) => onSelect([item.id], on)}
        />
      </span>
      <div className="relative flex min-w-0 flex-1 items-center gap-2 pr-4 transition-colors duration-[160ms] motion-reduce:transition-none hover:bg-state-hover focus-within:bg-state-hover">
        <button
          type="button"
          onClick={() => onOpen(item.id)}
          className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-1 focus-visible:after:ring-inset focus-visible:after:ring-line-focus"
        >
          <Icon className="size-4 shrink-0 text-secondary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-main">{item.title}</span>
            <span
              className={`mt-1 flex min-w-0 items-center gap-x-2 overflow-hidden whitespace-nowrap text-[12px] text-tertiary${
                showFolder ? ' h-5 flex-wrap gap-y-3' : ''
              }`}
            >
              {showFolder && (
                <>
                  {when && <span className="max-w-full truncate">{when}</span>}
                  <span className="max-w-48 shrink-0 truncate">{folderLabel(item.folder)}</span>
                </>
              )}
              <span className="shrink-0">{kindLabel(item.kind)}</span>
              <span className="shrink-0">
                <StatusBadge status={item.status} />
              </span>
              <span className="max-w-48 shrink-0 truncate">{author}</span>
              {when && !showFolder && (
                <span className="min-w-0 truncate">
                  <span aria-hidden>· </span>
                  {when}
                </span>
              )}
            </span>
          </span>
        </button>
        <span className="relative z-10 flex shrink-0 flex-wrap justify-end gap-1.5 empty:hidden">
          {action}
        </span>
        <ChevronRight className="size-4 shrink-0 text-tertiary" aria-hidden />
      </div>
    </li>
  )
}

/** Marks or clears every row of one folder; partly marked shows a dash. */
function FolderCheckbox({
  folder,
  ids,
  selected,
  onSelect,
}: {
  folder: string
  ids: string[]
  selected: ReadonlySet<string>
  onSelect: (ids: string[], on: boolean) => void
}) {
  const marked = ids.filter((id) => selected.has(id)).length
  const all = marked === ids.length
  const some = marked > 0 && !all

  return (
    <Checkbox
      className="mr-1.5 data-[indeterminate]:border-action-primary data-[indeterminate]:bg-action-primary"
      checked={all}
      indeterminate={some}
      aria-label={t('Select folder {name}', { name: folderLabel(folder) })}
      onCheckedChange={() => onSelect(ids, !all)}
    >
      {some ? <Minus className="h-3 w-3" strokeWidth={2.4} /> : undefined}
    </Checkbox>
  )
}
