// A page address that names no page this reader can see: never shows the raw id as a title.
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { WikiBlank } from './WikiBlank'
import { WikiFrame } from './WikiFrame'

import type { ReactNode } from 'react'

export function WikiNotAvailable({
  aside,
  bar,
  onStart,
}: {
  aside: ReactNode
  bar: ReactNode
  onStart: () => void
}) {
  return (
    <WikiFrame aside={aside}>
      {bar}
      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <WikiBlank
          title={t('This page is not available to you.')}
          action={
            <Button size="sm" variant="secondary" onClick={onStart}>
              {t('Go to the Wiki start')}
            </Button>
          }
        />
      </div>
    </WikiFrame>
  )
}
