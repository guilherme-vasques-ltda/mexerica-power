import { LoaderCircle } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { chatImageModelLabel, chatImageQualityLabel } from './chatImageCopy'
import { CHAT_IMAGE_PROVIDER_NAMES, chatImageUsd } from './chatImageDirect'

import type { ChatImageQuote } from './chatImageDirect'

/** The explicit ok before a direct request: who pays, how much, and what leaves this computer. */
export function ChatImageDirectConsent({
  quote,
  prompt,
  editing,
  running,
  onBack,
  onStop,
  onSend,
}: {
  quote: ChatImageQuote
  prompt: string
  editing: boolean
  running: boolean
  onBack: () => void
  onStop: () => void
  onSend: () => void
}) {
  const provider = CHAT_IMAGE_PROVIDER_NAMES[quote.provider]
  const price = chatImageUsd(quote.usdMicros)
  const ceiling = quote.basis === 'conservative'
  const facts = [
    editing
      ? t('Sent to {provider}: your text and only the chosen image.', { provider })
      : t('Sent to {provider}: your text.', { provider }),
    t('If you stop after sending, you may still be charged.'),
    editing
      ? t('The new image stays only on this computer and does not sync. The original is kept.')
      : t('The image stays only on this computer and does not sync.'),
  ]

  return (
    <>
      <ModalBody className="space-y-3">
        <h3 className="text-[14px] font-medium text-main">{t('Confirm before sending')}</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border border-line-control p-3 text-[13px]">
          <dt className="text-secondary">{t('Paid by')}</dt>
          <dd className="min-w-0 truncate text-main">{quote.payerLabel}</dd>
          <dt className="text-secondary">
            {ceiling ? t('Up to') : quote.quality ? t('Published price') : t('Price')}
          </dt>
          <dd className="tabular-nums text-main">{price}</dd>
          {quote.quality && (
            <>
              <dt className="text-secondary">{t('Quality')}</dt>
              <dd className="text-main">{chatImageQualityLabel(quote.quality)}</dd>
            </>
          )}
        </dl>
        {ceiling && (
          <p className="text-[12.5px] leading-5 text-secondary">
            {t(
              'This is an estimated ceiling, not the expected price. The final charge is usually lower.',
            )}
          </p>
        )}
        <ul className="list-disc space-y-1 pl-5 text-[12.5px] leading-5 text-secondary">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
        <div className="space-y-1 rounded-lg bg-surface-sunken p-3">
          <p className="text-[12px] text-tertiary">
            {quote.name} · {chatImageModelLabel(quote.model)}
          </p>
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-[12.5px] text-main">
            {prompt.trim()}
          </p>
        </div>
      </ModalBody>
      <ModalFooter
        status={
          running && (
            <span role="status" className="flex items-center gap-2">
              <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
              {editing ? t('Editing the image…') : t('Creating the image…')}
            </span>
          )
        }
      >
        {running ? (
          <Button variant="ghost" size="sm" onClick={onStop}>
            {t('Stop')}
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={onBack}>
            {t('Back')}
          </Button>
        )}
        <Button size="sm" disabled={running} onClick={onSend}>
          {t('Accept the charge and send')}
        </Button>
      </ModalFooter>
    </>
  )
}
