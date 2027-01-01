import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { CardGrid } from './CardGrid'

import type { ComponentProps, ReactNode } from 'react'

/** Where a new connection starts: every AI that can be added. */
export function AddConnection({
  bare,
  notice,
  ...cards
}: ComponentProps<typeof CardGrid> & { bare: boolean; notice: ReactNode }) {
  return (
    <>
      <SectionHeader
        sub={bare}
        title={t('Add connection')}
        description={t(
          'Choose where your AI is. You can have more than one connection to the same provider.',
        )}
      />
      {notice}
      <CardGrid {...cards} />
    </>
  )
}
