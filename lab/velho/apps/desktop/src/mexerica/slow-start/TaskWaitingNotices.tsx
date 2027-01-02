// The one place under a Task's status line: the slow-start notice, or else the tip.
import { useWaitedFor } from '../waiting/waitClock'
import { taskIsWaiting } from '../waiting-tip/context'
import { TaskWaitingTip } from '../waiting-tip/TaskWaitingTip'

import { keepWaiting, useKeptWaiting, useStopAndSwitch } from './exits'
import { canTakeBack, silentMessage, SLOW_START_MS } from './rule'
import { SlowStartNotice } from './SlowStartNotice'

import type { Tab } from '../../components/agent/panel/model'

export function TaskWaitingNotices({
  tab,
  statusLabel,
  sendingFeedback,
}: {
  tab: Tab
  statusLabel: string | null
  sendingFeedback: boolean
}) {
  const waiting = taskIsWaiting(tab, statusLabel, sendingFeedback)
  const asked = tab.messages.findLast((message) => message.role === 'user')
  const turnKey = `${tab.sessionId}:${asked?.id ?? ''}`
  const since = asked?.createdAt
  const due = useWaitedFor(turnKey, waiting, SLOW_START_MS, since)
  const kept = useKeptWaiting(turnKey)
  const exit = useStopAndSwitch(tab.sessionId)
  // It keeps the tip's place even once closed: one thing under the line per wait.
  const silent = due && waiting ? silentMessage(tab) : null
  const open = Boolean(silent) && !kept
  const stopAndSwitch =
    open && silent && exit && canTakeBack(tab, silent)
      ? () => exit(silent.id, silent.metadata?.mentions)
      : undefined

  if (!waiting) return null

  return (
    <div className="-mt-3">
      <SlowStartNotice
        open={open}
        onStopAndSwitch={stopAndSwitch}
        onKeepWaiting={tab.readOnly ? undefined : () => keepWaiting(turnKey)}
      />
      <TaskWaitingTip {...{ tab, waiting, since }} replaced={Boolean(silent)} />
    </div>
  )
}
