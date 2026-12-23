// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { PreviewCard } from '@base-ui/react/preview-card'
import { useId } from 'react'

import { t } from '../../i18n'

import { BotPinFace } from './BotPinFace'

import type { Item } from './types'
import type { ReactElement } from 'react'

export function BotPinPreview({
  bot,
  trigger,
  open,
  onOpenChange,
}: {
  bot: Item
  trigger: ReactElement
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const triggerId = useId()
  const status =
    bot.dot === 'waiting'
      ? t('Needs your input')
      : bot.failed
        ? t('Failed')
        : bot.typing || bot.foldedIndicator === 'turn' || bot.foldedIndicator === 'background'
          ? t('Working')
          : null

  return (
    <PreviewCard.Root open={open} onOpenChange={onOpenChange} triggerId={triggerId}>
      <PreviewCard.Trigger id={triggerId} delay={350} closeDelay={150} render={trigger} />
      <PreviewCard.Portal>
        <PreviewCard.Positioner
          anchor={() => {
            const face = document.getElementById(triggerId)
            const zone = face?.closest('[data-bot-pin-zone]')

            if (!face || !zone) return face

            return {
              getBoundingClientRect: () => {
                const { x, width } = zone.getBoundingClientRect()
                const { y, height } = face.getBoundingClientRect()

                return new DOMRect(x, y, width, height)
              },
            }
          }}
          side="right"
          align="start"
          sideOffset={16}
          className="z-floating"
        >
          <PreviewCard.Popup className="w-64 max-w-[calc(100vw-24px)] rounded-lg border border-line-control/60 bg-surface-raised p-3 text-main shadow-[shadow:var(--surface-shadow)] outline-none">
            <div className="flex min-w-0 items-center gap-2">
              <BotPinFace item={bot} size={32} />
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{bot.label}</div>
                {bot.time && <div className="text-xs text-tertiary">{bot.time}</div>}
              </div>
            </div>
            <p className="mt-2 line-clamp-3 break-words text-sm text-secondary">
              {bot.preview || t('No messages yet')}
            </p>
            {status && <p className="mt-2 text-xs font-medium text-main">{status}</p>}
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  )
}
