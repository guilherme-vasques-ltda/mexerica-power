import { useState } from 'react'

import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { tokensLabel } from './director-labels'

import type { DirectorView } from './director-types'
import type { DirectorWrites } from './useDirectorWrites'

export function DirectorAdvancedActions({
  view,
  writes,
  lessonsSupported,
  onLessons,
}: {
  view: DirectorView
  writes: DirectorWrites
  lessonsSupported: boolean
  onLessons: () => void
}) {
  const [confirm, setConfirm] = useState(false)

  return (
    <section className="flex flex-col gap-3 text-[12.5px] text-secondary">
      <p>
        {t('Usage this week')}:{' '}
        {t(
          'Estimated classification input tokens: {n}. Excludes second opinions. This is not a cost.',
          { n: tokensLabel(view.status.tokensThisWeek) },
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {lessonsSupported && (
          <Button size="xs" variant="secondary" onClick={onLessons}>
            {`${t('Manage lessons')} (${String(view.status.lessons)})`}
          </Button>
        )}
        <Button
          size="xs"
          variant="secondary"
          disabled={writes.busy || view.mode === 'off' || view.autonomousBlockedReason === 'paused'}
          onClick={() => writes.wake.mutate('sweep')}
        >
          {t('Check all tasks again')}
        </Button>
        <Button size="xs" variant="ghost" disabled={writes.busy} onClick={() => setConfirm(true)}>
          {t('Restart conversation')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title={t('Restart the Director’s conversation?')}
        description={t(
          'It forgets what it has already seen and its last summary. The activity log stays.',
        )}
        confirmLabel={t('Restart')}
        destructive
        onConfirm={() => {
          setConfirm(false)
          writes.reset.mutate()
        }}
        onClose={() => setConfirm(false)}
      />
    </section>
  )
}
