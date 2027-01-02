import { useMemo } from 'react'

import { runtimeIsExecuting } from '../../../lib/runtimeExecution'

import { RewindContext } from './context'

import type { Tab } from '../../../components/agent/panel/model'
import type { ReactNode } from 'react'

export function RewindScope({
  tab,
  teamId,
  children,
}: {
  tab: Tab
  teamId?: string
  children: ReactNode
}) {
  const { sessionId, rewinds } = tab
  const allowed = tab.canRewind === true && !tab.readOnly
  const busy = tab.streaming || runtimeIsExecuting(tab.runtimeState)
  const lastMessageId = tab.messages.at(-1)?.id
  const target = useMemo(
    () =>
      allowed && teamId && sessionId ? { teamId, sessionId, rewinds, busy, lastMessageId } : null,
    [allowed, teamId, sessionId, rewinds, busy, lastMessageId],
  )

  return <RewindContext.Provider value={target}>{children}</RewindContext.Provider>
}
