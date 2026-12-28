import { lazy, Suspense } from 'react'

import { t } from '../../i18n'

import type { ComponentProps } from 'react'

const Studio = lazy(() => import('./GameStudio'))

export function GamePanel(props: ComponentProps<typeof Studio>) {
  return (
    <Suspense fallback={<span className="p-3 text-secondary">{t('Loading…')}</span>}>
      <Studio {...props} />
    </Suspense>
  )
}
