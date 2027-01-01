import { useContext } from 'react'

import { useTowerWaiting } from './column'
import { BergaScreenContext } from './context'
import { WaitingLine } from './WaitingLine'

import type { ReactNode } from 'react'

/** The line above the box while the collapsed column says something waits; else nothing. */
export function useWaitingLine(
  teamId: string,
  userId: string,
  berga: boolean,
  onOpenConversation: (sessionId: string) => void,
): ReactNode {
  const screen = useContext(BergaScreenContext)
  const waiting = useTowerWaiting()

  if (!screen || !berga || !waiting) return undefined

  return <WaitingLine teamId={teamId} userId={userId} onOpenConversation={onOpenConversation} />
}
