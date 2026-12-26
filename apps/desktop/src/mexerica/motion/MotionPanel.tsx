import { lazy, Suspense } from 'react'

import { t } from '../../i18n'
import { PanelErrorBoundary } from '../error-recovery/PanelErrorBoundary'

import type { ComponentProps } from 'react'

const Studio = lazy(() => import('./StudioPanel'))

export function MotionPanel(props: ComponentProps<typeof Studio>) {
  return (
    <PanelErrorBoundary
      panel="motion"
      resetKey={props.active ? props.bot : null}
      onClose={props.close}
    >
      <Suspense
        fallback={props.active ? <span className="p-3 text-secondary">{t('Loading…')}</span> : null}
      >
        <Studio {...props} />
      </Suspense>
    </PanelErrorBoundary>
  )
}
