// MEP-997: what a new chat on a machine above its RAM limit says, with its choices.
import { MemoryStick } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { blockedReason } from './presentation'

import type { MachineMemory } from './presentation'

export function MemoryHoldNotice({
  memory,
  waiting,
  onWait,
  onCancel,
  onChooseOther,
}: {
  memory: MachineMemory
  waiting: boolean
  onWait: () => void
  onCancel: () => void
  onChooseOther?: () => void
}) {
  const titleId = useId()

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="mb-2 flex flex-wrap items-start gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2"
    >
      <MemoryStick aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-error" strokeWidth={2} />
      <div className="min-w-0 flex-1">
        <div id={titleId} className="text-[12.5px] font-medium text-main">
          {blockedReason(memory)}
        </div>
        <div className="text-[12px] text-secondary">
          {waiting
            ? t('Waiting for memory to free up on {name}. The message goes out by itself.', {
                name: memory.name,
              })
            : t(
                'To keep {name} from freezing, no new session starts on it now. What is already running goes on.',
                { name: memory.name },
              )}
        </div>
      </div>
      <div className="flex shrink-0 gap-1.5">
        {waiting ? (
          <Button size="sm" variant="secondary" onClick={onCancel}>
            {t('Stop waiting')}
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={onWait}>
            {t('Wait and send')}
          </Button>
        )}
        {onChooseOther && (
          <Button size="sm" variant="secondary" onClick={onChooseOther}>
            {t('Pick another machine')}
          </Button>
        )}
      </div>
    </div>
  )
}
