import { useSyncExternalStore } from 'react'

import { useBergaEnabled } from '../../queries'
import { useBergaScreen } from '../preference'

/** Room for every entry with its name; below it the column keeps to icons. */
const TALL = '(min-height: 700px)'

function subscribe(listener: () => void) {
  const query = window.matchMedia?.(TALL)

  query?.addEventListener('change', listener)

  return () => query?.removeEventListener('change', listener)
}

const isTall = () => window.matchMedia?.(TALL).matches ?? true

/**
 * The left side of Berga's new screen: nothing with the switch off, outside the team's own list or
 * where the server has no Berga. `docked` is the list on screen beside the column.
 */
export function useBergaColumn(
  teamId: string,
  userId: string,
  { teamView, collapsed, docked }: { teamView: boolean; collapsed: boolean; docked: boolean },
) {
  const on = useBergaScreen(teamId, userId)
  const offered = useBergaEnabled(teamId)
  const tall = useSyncExternalStore(subscribe, isTall, isTall)

  return on && offered && teamView ? { named: tall && !collapsed, docked } : undefined
}
