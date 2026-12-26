import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export function DraftActions({ discard, resume }: { discard: () => void; resume: () => void }) {
  const [confirm, ask] = useState(false)

  if (confirm)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p>{t('Discard draft?')}</p>
        <Button size="sm" variant="secondary" onClick={() => ask(false)}>
          {t('Cancel')}
        </Button>
        <Button size="sm" variant="ghost" onClick={discard}>
          {t('Discard draft')}
        </Button>
      </div>
    )

  return (
    <>
      <Button size="sm" variant="secondary" onClick={resume}>
        {t('Continue')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => ask(true)}>
        {t('Discard draft')}
      </Button>
    </>
  )
}
