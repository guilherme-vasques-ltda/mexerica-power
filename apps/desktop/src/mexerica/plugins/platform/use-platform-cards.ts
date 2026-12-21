import { useEffect, useState } from 'react'

import { usePluginCatalog } from '../queries.ts'

import { cardsOnTab, platformCards } from './model.ts'

import type { Card } from './model.ts'

const SLOW_MS = 600

export type PlatformState =
  | { status: 'hidden' }
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; cards: Card[]; empty: boolean }

/** True once `on` has held for `ms`, so a fast answer never flashes a loading line. */
function useAfter(on: boolean, ms: number) {
  const [late, setLate] = useState(false)

  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setLate(true), ms)

    return () => {
      clearTimeout(timer)
      setLate(false)
    }
  }, [on, ms])

  return on && late
}

/**
 * The platform catalog for the Plugins page. Anything but a server that announced it
 * (older server, flag off, no answer yet) is `hidden`, and the page stays as it was.
 */
export function usePlatformCards(teamId: string): PlatformState {
  const query = usePluginCatalog(teamId)
  const slow = useAfter(query.isPending, SLOW_MS)

  if (query.isError) return { status: 'error', retry: () => void query.refetch() }
  if (query.isPending) return slow ? { status: 'loading' } : { status: 'hidden' }
  if (!query.data?.available) return { status: 'hidden' }

  return {
    status: 'ready',
    cards: platformCards(query.data.plugins),
    empty: query.data.plugins.length === 0,
  }
}

/** How many cards the platform adds to a tab, for the page's tab counts. */
export const platformCount = (platform: PlatformState, tab: string) =>
  platform.status === 'ready' ? cardsOnTab(platform.cards, tab).length : 0
