import { Button } from '../../../components/ui/button'

import { useMenuEntries } from './menuEntries'
import { EntryText, MenuEntryRow } from './MenuEntryRow'

const ENTRIES = ['plan', 'computer', 'memory', 'context'] as const

/** Plan usage, computer, memory and conversation space, at the foot of the AI menu. */
export function AiMenuRows({
  popover,
  onPick,
}: {
  /** The picker with columns is a popover, whose rows are buttons; the short one is a menu. */
  popover: boolean
  onPick: (run: (() => void) | undefined) => void
}) {
  const entries = useMenuEntries()
  const shown = ENTRIES.filter((id) => entries[id])

  if (!shown.length) return null

  return (
    <div data-ai-menu-rows="" className="shrink-0 border-t border-line-control/60 p-1">
      {shown.map((id) => {
        const entry = entries[id]!

        if (!popover) return <MenuEntryRow key={id} entry={entry} onPick={onPick} />

        return (
          <Button
            key={id}
            variant="ghost"
            size="sm"
            disabled={!entry.onSelect}
            className="h-auto min-h-8 w-full justify-start gap-2.5 !whitespace-normal py-1 text-start disabled:opacity-100"
            onClick={() => onPick(entry.onSelect)}
          >
            <span className="flex size-4 shrink-0 items-center justify-center text-tertiary">
              {entry.icon}
            </span>
            <span className="min-w-0 flex-1">
              <EntryText entry={entry} />
            </span>
          </Button>
        )
      })}
    </div>
  )
}
