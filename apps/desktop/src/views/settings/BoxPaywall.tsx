// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useSyncExternalStore } from 'react'

import { boxPaywall } from './boxPaywallStore'
import { useBoxAvailable } from './useAgentDevices'

const LazyBoxPaywall = lazy(() =>
  import('./BoxPaywallDialog').then((m) => ({ default: m.BoxPaywall })),
)

/** The one Box paywall, mounted once at the app root and opened by `openBoxPaywall`. */
export function BoxPaywallHost() {
  const request = useSyncExternalStore(boxPaywall.subscribe, boxPaywall.current)
  const boxAvailable = useBoxAvailable()

  return request ? (
    <Suspense fallback={null}>
      <LazyBoxPaywall key={request.id} request={request} available={boxAvailable} />
    </Suspense>
  ) : null
}
