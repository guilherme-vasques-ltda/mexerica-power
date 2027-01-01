import { MenuItem } from '../../../components/ui/menu'

import type { MenuEntry } from './menuEntries'

export function EntryText({ entry }: { entry: MenuEntry }) {
  return (
    <>
      <span className={entry.className}>{entry.label}</span>
      {entry.hint && (
        <span className="block whitespace-pre-line text-[11px] leading-4 text-tertiary">
          {entry.hint}
        </span>
      )}
    </>
  )
}

export function MenuEntryRow({
  entry,
  onPick,
}: {
  entry: MenuEntry
  onPick: (run: (() => void) | undefined) => void
}) {
  return (
    <MenuItem
      icon={entry.icon}
      selected={entry.selected}
      unavailable={!entry.onSelect}
      onClick={() => onPick(entry.onSelect)}
    >
      <EntryText entry={entry} />
    </MenuItem>
  )
}
