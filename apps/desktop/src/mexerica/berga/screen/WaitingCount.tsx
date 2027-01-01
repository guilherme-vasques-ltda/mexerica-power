import { useEffect } from 'react'

import { useTower } from '../useTower'

import { setTowerWaiting } from './column'
import { waitingOf } from './sections'

const noInbox = () => {}

/** Stands in for the collapsed column: publishes how much waits, and draws nothing. */
export function WaitingCount({ teamId, userId }: { teamId: string; userId: string }) {
  const { rows, page } = useTower(teamId, userId, noInbox)
  const { count } = waitingOf(rows, page)

  useEffect(() => setTowerWaiting(count), [count])
  useEffect(() => () => setTowerWaiting(0), [])

  return null
}
