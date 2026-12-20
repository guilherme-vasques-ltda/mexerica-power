// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MobileSimulatorPanel } from './MobileSimulatorPanel.tsx'
import { SimulatorErrorBoundary } from './SimulatorErrorBoundary.tsx'

import type { WorkspaceTabState } from '../../app/workspaceTabState.ts'

export function SimulatorDockPane({ tab, visible }: { tab: WorkspaceTabState; visible: boolean }) {
  if (tab.scope.kind !== 'team') return null

  return (
    <SimulatorErrorBoundary key={tab.id}>
      <MobileSimulatorPanel
        teamId={tab.scope.teamId}
        ownerId={tab.id}
        sessionId={tab.mobileSimulatorSessionId ?? null}
        visible={visible}
      />
    </SimulatorErrorBoundary>
  )
}
