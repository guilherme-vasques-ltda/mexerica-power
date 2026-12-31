import { lazy, Suspense } from 'react'

import type WorkQuestion from './WorkQuestion'
import type { ComponentProps } from 'react'

// The cards a question may need are many: they load when the first one is opened.
const Question = lazy(() => import('./WorkQuestion'))

export function LazyWorkQuestion(props: ComponentProps<typeof WorkQuestion>) {
  return (
    <Suspense fallback={null}>
      <Question {...props} />
    </Suspense>
  )
}
