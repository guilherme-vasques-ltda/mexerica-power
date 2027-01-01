import { useContext } from 'react'

import { useTower } from '../useTower'

import { useTowerColumn } from './column'
import { BergaScreenContext } from './context'
import { towerSections } from './sections'
import { WaitingLine } from './WaitingLine'

import type { ReactNode } from 'react'

const noInbox = () => {}

/** The line above the box while the column is collapsed and something waits; else nothing. */
export function useWaitingLine(
  teamId: string,
  userId: string,
  berga: boolean,
  onOpenConversation: (sessionId: string) => void,
): ReactNode {
  const screen = useContext(BergaScreenContext)
  const { open } = useTowerColumn()
  const active = screen && berga && !open
  const state = useTower(teamId, userId, noInbox, active)

  if (!active || !state.page) return undefined
  const entries = towerSections(state.rows, state.page.requests).waiting
  const { proposals } = state.page

  if (!entries.length && !proposals.length) return undefined

  return (
    <WaitingLine
      entries={entries}
      proposals={proposals}
      state={state}
      teamId={teamId}
      onOpenConversation={onOpenConversation}
    />
  )
}
