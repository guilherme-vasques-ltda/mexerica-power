import { Suspense, lazy } from 'react'

import type { ComponentProps } from 'react'

const TowerInner = lazy(() => import('./TowerView').then((m) => ({ default: m.TowerView })))
const FeedInner = lazy(() => import('./TowerFeed').then((m) => ({ default: m.TowerFeed })))

/** The Control tower, loaded on first open. */
export function LazyTower(props: ComponentProps<typeof TowerInner>) {
  return (
    <Suspense fallback={<div className="h-full min-w-0 flex-1" />}>
      <TowerInner {...props} />
    </Suspense>
  )
}

/** The Control tower's compact list, beside BERGA's chat, loaded on first open. */
export function LazyTowerFeed(props: ComponentProps<typeof FeedInner>) {
  return (
    <Suspense fallback={<div className="h-full min-w-0 flex-1" />}>
      <FeedInner {...props} />
    </Suspense>
  )
}
