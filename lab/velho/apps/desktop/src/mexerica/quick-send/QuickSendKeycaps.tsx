// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { useComposerSendKeyMode } from '../composer-send/preference'

import { SEND_AND_NEXT_COMBO, SEND_NOW_COMBO } from './shortcuts'

/**
 * Subtle inline keycap actions rendered beside the composer send button when
 * quick-send shortcuts are available.
 */
export function QuickSendKeycaps({
  canSendNow,
  hasNextPending,
  sendDisabled,
  hasPayload,
  onSendNow,
  onSendAndNext,
}: {
  canSendNow: boolean
  hasNextPending: boolean
  sendDisabled: boolean
  hasPayload: boolean
  onSendNow?: () => void
  onSendAndNext?: () => void
}) {
  const sendKeyMode = useComposerSendKeyMode()

  if (sendDisabled || !hasPayload) return null

  const showSendNow = sendKeyMode === 'enter-to-send' && canSendNow && Boolean(onSendNow)
  const showSendAndNext = hasNextPending && Boolean(onSendAndNext)

  if (!showSendNow && !showSendAndNext) return null

  return (
    <div className="flex items-center gap-1">
      {showSendNow && (
        <Tooltip
          content={t('Send now')}
          trigger={
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="group h-6 px-1 text-tertiary hover:text-primary"
              aria-label={t('Send now')}
              onClick={onSendNow}
            />
          }
        >
          <Kbd combo={SEND_NOW_COMBO} className="group-hover:text-primary" />
        </Tooltip>
      )}
      {showSendAndNext && (
        <Tooltip
          content={t('Send and go to next pending')}
          trigger={
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="group h-6 px-1 text-tertiary hover:text-primary"
              aria-label={t('Send and go to next pending')}
              onClick={onSendAndNext}
            />
          }
        >
          <Kbd combo={SEND_AND_NEXT_COMBO} className="group-hover:text-primary" />
        </Tooltip>
      )}
    </div>
  )
}
