import { CirclePause, Hand } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { setComputerUse, useComputerUse } from './use-computer-use'

/**
 * Stop for every bot on this computer while one is using it, and Resume while the person has
 * paused it (MEP-1077). Resume lives only here: a phone can stop, never resume.
 */
export function ComputerUseControl() {
  const { paused, active } = useComputerUse()
  const [busy, setBusy] = useState(false)

  const run = (resume: boolean) => {
    setBusy(true)
    const call = resume
      ? window.api.mexericaResumeComputerUse()
      : window.api.mexericaPauseComputerUse()

    void call
      .then(setComputerUse, (error: unknown) => {
        toast.apiError(
          resume
            ? t('Could not resume the bots on this computer')
            : t('Could not stop the bots on this computer'),
          error,
        )
      })
      .finally(() => setBusy(false))
  }

  if (paused)
    return (
      <div role="status" className="titlebar-no-drag flex items-center gap-1.5 text-[12px]">
        <CirclePause aria-hidden className="h-3.5 w-3.5 shrink-0 text-warning" />
        <span className="text-secondary">{t('Bots paused on this computer')}</span>
        <Tooltip content={t('Let bots use this computer again')}>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={busy}
            onClick={() => run(true)}
          >
            {t('Resume')}
          </Button>
        </Tooltip>
      </div>
    )
  if (!active) return null

  return (
    <Tooltip
      content={t('A bot is using this computer. Stop every bot here until you resume.')}
      triggerClassName="titlebar-no-drag"
    >
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => run(false)}>
        <Hand aria-hidden className="h-3.5 w-3.5 text-warning" />
        {t('Stop bots')}
      </Button>
    </Tooltip>
  )
}
