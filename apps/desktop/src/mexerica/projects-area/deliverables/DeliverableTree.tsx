import { ChevronRight, Folder } from 'lucide-react'

import { Checkbox } from '../../../components/ui/checkbox'
import { t } from '../../../i18n'

import { KIND_ICONS, authorName, folderLabel, kindLabel, updatedLabel } from './labels'
import { StatusBadge } from './StatusBadge'

import type { DeliverableSummary } from './contract'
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
      items: list.toSorted((a, b) => a.title.localeCompare(b.title)),
    }))
}

/** Every deliverable grouped by folder, each row opening its page. */
export function DeliverableTree({
  items,
  currentUserId,
  members,
  onOpen,
  selected,
  onToggle,
}: {
  items: DeliverableSummary[]
  currentUserId: string
  members: TeamMember[]
  onOpen: (id: string) => void
  selected?: ReadonlySet<string>
  onToggle?: (id: string) => void
}) {
  return (
    <div className="space-y-6">
      {byFolder(items).map(({ folder, items: rows }) => (
        <section key={folder || 'root'} aria-label={folderLabel(folder)}>
          <h2 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-secondary">
            <Folder className="size-3.5 text-tertiary" aria-hidden />
            <span className="min-w-0 truncate">{folderLabel(folder)}</span>
            <span className="font-normal tabular-nums text-tertiary">{rows.length}</span>
          </h2>
          <ul className="overflow-hidden rounded-xl border border-line-control bg-surface-sheet">
            {rows.map((item, index) => {
              const Icon = KIND_ICONS[item.kind]
              const author = authorName(item.source, currentUserId, members)
              const when = updatedLabel(item.updatedAt)

              return (
                <li
                  key={item.id}
                  className={`flex items-center${
                    index > 0 ? ' border-t border-line-control/60' : ''
                  }`}
                >
                  {onToggle && (
                    <span className="flex items-center self-stretch pl-4">
                      <Checkbox
                        checked={selected?.has(item.id) ?? false}
                        aria-label={t('Select {name}', { name: item.title })}
                        onCheckedChange={() => onToggle(item.id)}
                      />
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen(item.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left outline-none transition-colors duration-[160ms] motion-reduce:transition-none hover:bg-state-hover focus-visible:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
                  >
                    <Icon className="size-4 shrink-0 text-secondary" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-main">
                        {item.title}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-tertiary">
                        <span>{kindLabel(item.kind)}</span>
                        <StatusBadge status={item.status} />
                        <span>{author}</span>
                        {when && (
                          <>
                            <span aria-hidden>·</span>
                            <span>{when}</span>
                          </>
                        )}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-tertiary" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
