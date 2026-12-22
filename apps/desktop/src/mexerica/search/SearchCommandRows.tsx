import { PaletteCommandRows } from '../../components/session-search/PaletteCommandRows'

import { AskBergaRow } from './AskBergaRow'

import type { AskBerga } from './askBergaCommand'
import type { ComponentProps } from 'react'

/** Berga's line, then the pages and actions, counted as one list by the arrows. */
export function SearchCommandRows({
  ask,
  ...rows
}: ComponentProps<typeof PaletteCommandRows> & { ask: AskBerga | null }) {
  if (!ask) return <PaletteCommandRows {...rows} />
  const [question, ...commands] = rows.commands

  return (
    <>
      <AskBergaRow
        id={`${rows.listId}-0`}
        listId={`${rows.listId}-ask`}
        ask={ask}
        selected={rows.selectedIndex === 0}
        onSelect={() => rows.onSelect(0)}
        onRun={() => rows.onRun(question)}
      />
      {commands.length > 0 && <PaletteCommandRows {...rows} commands={commands} first={1} />}
    </>
  )
}
