import { filesOf, turnsVersion, useTurns } from '../chat/checkpoints/useCheckpoints'

import { taskIsWaiting, taskTipContext } from './context'
import { WaitingTipLine } from './WaitingTipLine'

import type { Tab } from '../../components/agent/panel/model'

/** The tip under a Task's status line. */
export function TaskWaitingTip({
  tab,
  statusLabel,
  sendingFeedback,
}: {
  tab: Tab
  statusLabel: string | null
  sendingFeedback: boolean
}) {
  const turns = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const changedFiles = turns.some((turn) => !turn.undone && filesOf(turn) > 0)

  return (
    <WaitingTipLine
      {...taskTipContext(tab, changedFiles)}
      waiting={taskIsWaiting(tab, statusLabel, sendingFeedback)}
      className="-mt-3"
    />
  )
}
