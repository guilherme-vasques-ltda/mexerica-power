// The deliverables a person keeps at hand in their own Drive (MEP-2645). Each row shows what the
// original is now; one they can no longer open says only that.
import { FolderSymlink, X } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { KIND_ICONS, kindLabel, updatedLabel } from '../projects-area/deliverables/labels'
import { changedAt, searchDeliverables } from '../projects-area/deliverables/listView'
import { openDeliverablesPage } from '../projects-area/deliverables/navigation'
import { useShortcuts } from '../projects-area/deliverables/shortcuts'

import type { DeliverableShortcut } from '../projects-area/deliverables/shortcuts'
import type { Location } from './library'

export function DriveShortcuts({ teamId, location }: { teamId: string; location: Location }) {
  const { target, folder, category, search } = location
  const home = (!target || target.scope === 'personal') && !folder && category === 'active'

  return home ? <Shortcuts teamId={teamId} search={search.trim()} /> : null
}

function Shortcuts({ teamId, search }: { teamId: string; search: string }) {
  const { enabled, list, items, remove, busy } = useShortcuts(teamId)

  if (!enabled) return null
  if (list.isError)
    return (
      <p role="alert" className="my-5 flex items-center gap-2 text-secondary">
        {t('Could not load your shortcuts.')}
        <Button size="xs" variant="ghost" onClick={() => void list.refetch()}>
          {t('Retry')}
        </Button>
      </p>
    )
  const found = new Set(
    searchDeliverables(
      items.flatMap(({ target }) => (target ? [target.item] : [])),
      search,
    ).map((item) => item.id),
  )
  const shown = search ? items.filter(({ target }) => target && found.has(target.item.id)) : items

  if (!shown.length) return null

  return (
    <section aria-labelledby="drive-shortcuts" className="mb-6 mt-5">
      <h2 id="drive-shortcuts" className="mb-2 text-[12px] font-semibold text-secondary">
        {t('Shortcuts to deliverables')}
      </h2>
      <ul className="max-h-80 overflow-y-auto rounded-xl border border-line-control bg-surface-sheet">
        {shown.map((shortcut, index) => (
          <li
            key={shortcut.id}
            className={`flex items-center gap-2 pe-3${
              index > 0 ? ' border-t border-line-control/60' : ''
            }`}
          >
            <ShortcutRow teamId={teamId} shortcut={shortcut} />
            <IconButton
              size="sm"
              icon={<X />}
              label={
                shortcut.target
                  ? t('Remove shortcut to {name}', { name: shortcut.target.item.title })
                  : t('Remove shortcut')
              }
              disabled={busy}
              onClick={() => remove.mutate(shortcut.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ShortcutRow({ teamId, shortcut }: { teamId: string; shortcut: DeliverableShortcut }) {
  if (!shortcut.target)
    return (
      <span className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-tertiary">
        <FolderSymlink className="size-4 shrink-0" aria-hidden />
        {t('Original not available')}
      </span>
    )
  const { item, projectName } = shortcut.target
  const Icon = KIND_ICONS[item.kind]
  const place = [projectName, item.folder].filter(Boolean).join(' / ')

  return (
    <button
      type="button"
      onClick={() => openDeliverablesPage(teamId, item.projectId, item.id)}
      className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-4 py-3 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
    >
      <span className="relative shrink-0">
        <Icon className="size-4 text-secondary" aria-hidden />
        <FolderSymlink
          className="absolute -bottom-1.5 -end-1.5 size-2.5 text-action-primary"
          aria-hidden
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-main">{item.title}</span>
        <span className="mt-0.5 block truncate text-[12px] text-tertiary">
          {[place, kindLabel(item.kind), `v${String(item.revision)}`, updatedLabel(changedAt(item))]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
    </button>
  )
}
