// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useSyncExternalStore } from 'react'

import { agentSetup } from './agentSetupStore'

const LazyAgentSetupContent = lazy(() =>
  import('./AgentSetupContent').then((m) => ({ default: m.AgentSetupContent })),
)

export function AgentSetupHost() {
  const request = useSyncExternalStore(agentSetup.subscribe, agentSetup.current)

  if (!request) return null

  return (
    <Suspense fallback={null}>
      <LazyAgentSetupContent request={request} />
    </Suspense>
  )
}
