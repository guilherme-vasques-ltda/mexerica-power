// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'
import { t } from '../../i18n/index.ts'

import type { WorkspaceActions } from '../../app/workspace/store/workspaceStore.ts'

export function openMobileSimulator(actions: WorkspaceActions, teamId: string, sessionId?: string) {
  actions.openTab(
    {
      ...createWorkspaceTab(teamId),
      active: 'team.mobile-simulator',
      ...(sessionId ? { mobileSimulatorSessionId: sessionId } : {}),
      restoredTitle: t('Mobile simulator'),
    },
    { openDock: true },
  )
}
