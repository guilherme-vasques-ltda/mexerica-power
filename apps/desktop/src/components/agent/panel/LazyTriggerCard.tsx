// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import type { TriggerCard } from './TriggerCard'
import type { ComponentProps } from 'react'

const TriggerCardInner = lazy(() =>
  import('./TriggerCard').then((m) => ({ default: m.TriggerCard })),
)

export function LazyTriggerCard(props: ComponentProps<typeof TriggerCard>) {
  return (
    <Suspense fallback={null}>
      <TriggerCardInner {...props} />
    </Suspense>
  )
}
