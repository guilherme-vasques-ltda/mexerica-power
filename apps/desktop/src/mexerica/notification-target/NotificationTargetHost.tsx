// Original clean-room implementation for Mexerica (MEP-1572).
import { useEffect, useRef, useState } from 'react'

import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { useInboxQuestions } from '../../views/inbox/useInboxQuestions'

import { isLatestClick } from './clickToken'
import { LISTING_WAIT_MS, refetchInboxSources } from './inboxRefetch'
import { resolveInboxTarget } from './inboxResolve'
import { clearPendingInboxTarget, usePendingInboxTarget } from './pendingStore'
import { realTimers } from './timers'

import type { PendingInboxTarget } from './pendingStore'
import type { Timers } from './timers'

function Resolver({
  pending,
  timers,
  refetch,
}: {
  pending: PendingInboxTarget
  timers: Timers
  refetch: (teamId: string) => Promise<unknown>
}) {
  const { click, teamId, target, done } = pending
  const rows = useInboxQuestions(teamId)
  // The listing took too long, and the one more reading has ended: nothing else is coming.
  const [timedOut, setTimedOut] = useState(false)
  const [settled, setSettled] = useState(false)
  const finished = useRef(false)
  const refetched = useRef(false)
  const alive = useRef(true)
  const outcome = resolveInboxTarget(rows, target)
  const found = outcome.kind === 'inbox'
  const needsRefetch = outcome.kind !== 'waiting' || timedOut

  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )

  useEffect(() => {
    if (finished.current) return
    if (!isLatestClick(click)) {
      finished.current = true
      clearPendingInboxTarget(click)

      return
    }
    if (outcome.kind === 'inbox') {
      finished.current = true
      clearPendingInboxTarget(click)
      done(outcome)
    } else if (settled) {
      finished.current = true
      clearPendingInboxTarget(click)
      done({ kind: 'transcript' })
    }
  }, [click, done, found, outcome, settled])

  useEffect(() => {
    if (rows) return
    const timer = timers.setTimeout(() => setTimedOut(true), LISTING_WAIT_MS)

    return () => timers.clearTimeout(timer)
  }, [rows, timers])

  useEffect(() => {
    if (!needsRefetch || found || refetched.current) return
    refetched.current = true
    void refetch(teamId).finally(() => {
      // Past a macrotask, so a listing that just landed is drawn before the answer is read.
      if (alive.current) timers.setTimeout(() => setSettled(true), 0)
    })
  }, [needsRefetch, found, teamId, refetch, timers])

  return null
}

/**
 * Settles a notification click that waits on the Inbox: reads the team's rows the way the
 * Inbox does, and tells the click where it goes. Drawn only while a click is waiting, and only
 * in the pane that took it.
 */
export function NotificationTargetHost({
  timers = realTimers,
  refetch = refetchInboxSources,
}: {
  timers?: Timers
  refetch?: (teamId: string) => Promise<unknown>
}) {
  const pending = usePendingInboxTarget()
  const pane = useWorkspacePane()

  if (!pending || !(pane?.active ?? true)) return null

  return <Resolver key={pending.click} pending={pending} timers={timers} refetch={refetch} />
}
