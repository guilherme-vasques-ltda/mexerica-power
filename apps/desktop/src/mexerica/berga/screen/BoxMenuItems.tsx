import { MenuSeparator } from '../../../components/ui/menu'

import { useMenuEntries } from './menuEntries'
import { MenuEntryRow } from './MenuEntryRow'

const ENTRIES = ['advice', 'decisions', 'council-settings'] as const

/** Berga's council and project decisions, in the message box's + menu. */
export function BoxMenuItems({ onPick }: { onPick: (run: (() => void) | undefined) => void }) {
  const entries = useMenuEntries()
  const shown = ENTRIES.filter((id) => entries[id])

  if (!shown.length) return null

  return (
    <>
      <MenuSeparator />
      {shown.map((id) => (
        <MenuEntryRow key={id} entry={entries[id]!} onPick={onPick} />
      ))}
      <MenuSeparator />
    </>
  )
}
