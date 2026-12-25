import { ExternalLink, LoaderCircle } from 'lucide-react'

import { CHAT_IMAGE_PRICING } from '../../../shared/mexerica/chat-images'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { chatImageModelLabel, chatImageQualityLabel } from './chatImageCopy'

import type { ChatImageAdvancedQuote } from '../../../shared/mexerica/chat-image-advanced'
import type { ChatImageProvider } from '../../../shared/mexerica/chat-images'
import type { ChatImageFormValue } from './chatImageDraft'

export type ChatImageConsentFooterProps = {
  editing: boolean
  running: boolean
  onBack: () => void
  onStop: () => void
  onSend: () => void
}

export function ChatImageConsentFooter({
  editing,
  running,
  onBack,
  onStop,
  onSend,
}: ChatImageConsentFooterProps) {
  return (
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
  )
}

/** The explicit ok before each request: nothing leaves this computer until Send is clicked. */
export function ChatImageConsent({
  provider,
  form,
  advanced,
  ...footer
}: ChatImageConsentFooterProps & {
  provider: ChatImageProvider | undefined
  form: ChatImageFormValue
  advanced?: ChatImageAdvancedQuote
}) {
  const { editing } = footer
  const facts = [
    ...(advanced
      ? [
          advanced.referenceCount
            ? t('OpenAI receives your text and the selected reference images.')
            : t('Sent to OpenAI: your text.'),
          ...(advanced.quality ? [t('Higher quality may cost more.')] : []),
          ...(advanced.contentFilter === 'less-restrictive'
            ? [t("Less restrictive filtering. The provider's rules still apply.")]
            : []),
          t('More references and larger images may cost more.'),
          ...(advanced.preview ? [t('A preview during generation may cost extra.')] : []),
        ]
      : [
          editing
            ? t('Sent to OpenAI: your text and only the chosen image.')
            : t('Sent to OpenAI: your text.'),
          t('Size 1024×1024, low quality.'),
        ]),
    t('If you stop after sending, you may still be charged.'),
    editing
      ? t('The new image stays only on this computer and does not sync. The original is kept.')
      : t('The image stays only on this computer and does not sync.'),
  ]

  return (
    <>
      <ModalBody className="space-y-3">
        <h3 className="text-[14px] font-medium text-main">{t('Confirm before sending')}</h3>
        <p className="text-[13px] leading-5 text-main">
          {t('This request is charged to your OpenAI API account, priced by usage.')}{' '}
          <a
            href={CHAT_IMAGE_PRICING}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-link underline-offset-2 hover:underline"
          >
            {t('See OpenAI prices')}
            <ExternalLink aria-hidden className="size-3" />
          </a>
        </p>
        <ul className="list-disc space-y-1 pl-5 text-[12.5px] leading-5 text-secondary">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
        {advanced && (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px] text-secondary">
            <dt>{t('Reference images')}</dt>
            <dd className="tabular-nums">{advanced.referenceCount}</dd>
            <dt>{t('Aspect ratio')}</dt>
            <dd>
              <bdi>{advanced.aspectRatio}</bdi>
            </dd>
            <dt>{t('Resolution')}</dt>
            <dd>
              <bdi>
                {advanced.resolution} · {advanced.width}×{advanced.height}
              </bdi>
            </dd>
            <dt>{t('Quality')}</dt>
            <dd>{chatImageQualityLabel(advanced.quality ?? 'low')}</dd>
            <dt>{t('Show preview during generation')}</dt>
            <dd>{advanced.preview ? t('Yes') : t('No')}</dd>
          </dl>
        )}
        <div className="space-y-1 rounded-lg bg-surface-sunken p-3">
          <p className="text-[12px] text-tertiary">
            {provider?.name}
            {form.model && ` · ${chatImageModelLabel(form.model)}`}
          </p>
          <p className="line-clamp-4 whitespace-pre-wrap break-words text-[12.5px] text-main">
            {form.prompt.trim()}
          </p>
        </div>
      </ModalBody>
      <ChatImageConsentFooter {...footer} />
    </>
  )
}
