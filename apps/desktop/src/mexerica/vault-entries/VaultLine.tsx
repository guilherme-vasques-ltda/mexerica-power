import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { t } from '../../i18n'
import { VaultItemDetail } from '../../views/settings/VaultItems'
import { personalReaders } from '../vault-readers'

import { CopyAsKey, EntryDetail } from './EntryDetail'
import { typeLabel } from './entryTypes'

import type { VaultDevice, VaultItemSummary } from '../../types/vault'
import type { Category } from './categories'
import type { EntrySummary, EntryView } from './contract'
import type { ReactNode } from 'react'

/** One line of the list: a typed entry (MEP-561), or a key saved by name for programs. */
export type Line = { id: string; title: string; category: Category | null } & (
  { entry: EntrySummary } | { item: VaultItemSummary }
)

/** What a line asks to have edited: the opened entry, or the named key whose value changes. */
export type EditLine = { view: EntryView } | { item: string }

/** One thing kept in the Vault: its name, a line about it, and its details opened in place. */
function VaultRow({
  title,
  about,
  warning,
  open,
  onToggle,
  children,
}: {
  title: string
  about: string
  warning?: string | false
  open: boolean
  /** Without it the row does not open. */
  onToggle?: () => void
  children?: ReactNode
}) {
  return (
    <li className="px-4 py-2.5">
      <button
        type="button"
        className="flex w-full items-center gap-3 text-start outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        aria-expanded={open}
        disabled={!onToggle}
        onClick={onToggle}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-main">{title}</span>
          <span className="block text-[12px] text-tertiary">{about}</span>
          {warning && <span className="mt-1 block text-[12px] text-warning">{warning}</span>}
        </span>
        {onToggle && (
          <ChevronDown
            aria-hidden
            className={clsx('size-4 shrink-0 text-tertiary', open && 'rotate-180')}
          />
        )}
      </button>
      {open && children}
    </li>
  )
}

export function VaultLine({
  line,
  userId,
  thisDeviceId,
  devices,
  entries,
  open,
  onToggle,
  onEdit,
  onSaved,
  onRemoved,
}: {
  line: Line
  userId: string
  thisDeviceId: string
  devices: VaultDevice[]
  /** Whether this server keeps typed entries. */
  entries: boolean
  open: boolean
  onToggle: () => void
  onEdit: (edit: EditLine) => void
  onSaved: (id: string) => void
  onRemoved: () => void
}) {
  if ('item' in line) {
    const { item } = line

    return (
      <VaultRow
        title={line.title}
        about={`${t('Used by programs')} · ${relativeTimeFromNow(item.updatedAt)}`}
        warning={
          !personalReaders(devices, item.deviceIds, thisDeviceId).length &&
          t(
            'No confirmed personal reader. Recover the value from its source, save it on a personal device and verify that it opens before removing the computer.',
          )
        }
        open={open}
        onToggle={onToggle}
      >
        <VaultItemDetail
          userId={userId}
          thisDeviceId={thisDeviceId}
          devices={devices}
          item={item}
          onReplace={() => onEdit({ item: item.name })}
        >
          {entries && <CopyAsKey name={item.name} onSaved={onSaved} />}
        </VaultItemDetail>
      </VaultRow>
    )
  }
  const { entry } = line

  if (!entry.shown)
    return (
      <VaultRow
        title={line.title}
        about={t('Not shared with this device, or saved by a newer app.')}
        open={false}
      />
    )

  return (
    <VaultRow
      title={line.title}
      about={`${typeLabel(entry.shown.type)} · ${relativeTimeFromNow(entry.updatedAt)}`}
      open={open}
      onToggle={onToggle}
    >
      <EntryDetail
        id={entry.id}
        revision={entry.revision}
        onEdit={(view) => onEdit({ view })}
        onRemoved={onRemoved}
      />
    </VaultRow>
  )
}
