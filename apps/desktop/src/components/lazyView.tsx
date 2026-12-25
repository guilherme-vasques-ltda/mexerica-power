import { Suspense, createElement, lazy } from 'react'

import type { ComponentType, ReactNode } from 'react'

/** The component `load` imports on first render, with `fallback` in its place until then. */
export function lazyView<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = null,
) {
  const Inner = lazy(async () => ({ default: await load() }))

  return function LazyView(props: P) {
    return (
      <Suspense fallback={fallback}>{createElement(Inner as ComponentType<P>, props)}</Suspense>
    )
  }
}
