// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, showsUser } from '../../app/accountStorage'
import { runtimeIsExecuting } from '../../lib/runtimeExecution'

import { useVisualGuideState } from './visualGuideStore'

import type { Tab } from '../../components/agent/panel/model'

export function useFirstTaskExample(
  tab: Tab | null,
  teamId: string | undefined,
  userId: string | undefined,
  visible: boolean,
) {
  const { open } = useVisualGuideState(teamId, userId)

  return Boolean(
    import.meta.env.VITE_BERGA_FIRST_TASK_EXAMPLE === '1' &&
    !open &&
    visible &&
    teamId &&
    userId &&
    !accountLeft() &&
    showsUser(userId) &&
    tab?.berga &&
    !tab.messages.length &&
    !tab.historyBaseIndex &&
    !tab.readOnly &&
    !tab.foreign &&
    !tab.unsaved &&
    !tab.slackThread &&
    !tab.botTopicOf &&
    !tab.streaming &&
    !tab.error &&
    !tab.agentSetupRequired &&
    !runtimeIsExecuting(tab.runtimeState),
  )
}
