// The buttons of the split window, by what it is showing.
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import type { SplitPhase } from './useSplit'

export function SplitFooter({
  phase,
  count,
  busy,
  tried,
  again,
  blocked,
  onClose,
  onByHand,
  onRetry,
  onCreate,
}: {
  phase: SplitPhase
  /** The parts that will be created. */
  count: number
  busy: boolean
  tried: boolean
  /** Some part failed, so the button does only what is missing. */
  again: boolean
  blocked: boolean
  onClose: () => void
  onByHand: () => void
  onRetry: () => void
  onCreate: () => void
}) {
  const create = () => {
    if (busy) return t('Creating…')
    if (again) return t('Try again')

    return count === 1 ? t('Create 1 sub-issue') : t('Create {count} sub-issues', { count })
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3">
      <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
        {tried ? t('Close') : t('Cancel')}
      </Button>
      {(phase === 'empty' || phase === 'unsupported' || phase === 'limit') && (
        <Button size="sm" onClick={onByHand}>
          {t('Create by hand')}
        </Button>
      )}
      {(phase === 'failed' || phase === 'busy') && (
        <Button size="sm" onClick={onRetry}>
          {t('Try again')}
        </Button>
      )}
      {phase === 'review' && (
        <Button size="sm" disabled={busy || !count || blocked} onClick={onCreate}>
          {create()}
        </Button>
      )}
    </div>
  )
}
