import { filesOf, turnsVersion, useTurns } from '../chat/checkpoints/useCheckpoints'

import { taskTipContext } from './context'
import { WaitingTipLine } from './WaitingTipLine'

import type { Tab } from '../../components/agent/panel/model'

/** The tip under a Task's status line. */
export function TaskWaitingTip({
  tab,
  waiting,
  replaced,
  since,
}: {
  tab: Tab
  waiting: boolean
  replaced: boolean
  since?: number
}) {
  const turns = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const changedFiles = turns.some((turn) => !turn.undone && filesOf(turn) > 0)

  return (
    <WaitingTipLine {...taskTipContext(tab, changedFiles)} {...{ waiting, replaced, since }} />
  )
}
