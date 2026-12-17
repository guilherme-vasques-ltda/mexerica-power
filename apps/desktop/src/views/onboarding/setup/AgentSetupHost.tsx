// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useSyncExternalStore } from 'react'

import { PanelErrorBoundary } from '../../../mexerica/error-recovery/PanelErrorBoundary'

import { agentSetup } from './agentSetupStore'

const LazyAgentSetupContent = lazy(() =>
  import('./AgentSetupContent').then((m) => ({ default: m.AgentSetupContent })),
)

export function AgentSetupHost() {
  const request = useSyncExternalStore(agentSetup.subscribe, agentSetup.current)

  return (
    <PanelErrorBoundary
      panel="agent-setup"
      variant="modal"
      resetKey={request ? `${request.kind}:${request.teamId ?? ''}` : false}
      onClose={agentSetup.close}
    >
      {request ? (
        <Suspense fallback={null}>
          <LazyAgentSetupContent request={request} />
        </Suspense>
      ) : null}
    </PanelErrorBoundary>
  )
}
