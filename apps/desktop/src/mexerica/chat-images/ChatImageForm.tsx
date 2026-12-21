import { LoaderCircle } from 'lucide-react'

import { CHAT_IMAGE_PROMPT_LIMIT } from '../../../shared/mexerica/chat-images'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { Field } from '../connect-ai/ConnectAiParts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { chatImageModelLabel } from './chatImageCopy'
import { chatImageRequest } from './chatImageDraft'
import { useChatImageUrl } from './useChatImageUrl'

import type {
  ChatImageAttachment,
  ChatImageDirectOption,
  ChatImageProvider,
  ChatImageScope,
} from '../../../shared/mexerica/chat-images'
import type { ChatImageChoice } from './chatImageDirect'
import type { ChatImageFormValue, ChatImageRequest } from './chatImageDraft'

export function ChatImageForm({
  scope,
  providers,
  offers,
  choices,
  source,
  form,
  canCreate,
  preparing,
  onChange,
  onBack,
  onDropSource,
  onReview,
}: {
  scope: ChatImageScope
  providers: ChatImageProvider[]
  offers: ChatImageDirectOption[]
  choices: ChatImageChoice[]
  source: ChatImageAttachment | undefined
  form: ChatImageFormValue
  canCreate: boolean
  preparing: boolean
  onChange: (form: ChatImageFormValue) => void
  onBack: () => void
  onDropSource: () => void
  onReview: (request: ChatImageRequest) => void
}) {
  const provider = choices.find((item) => item.id === form.providerId)
  const preview = useChatImageUrl(scope, source?.id)
  const draft = canCreate ? chatImageRequest(form, providers, offers, source) : undefined

  return (
    <>
      <ModalBody className="space-y-4">
        {source && (
          <div className="flex items-center gap-3 rounded-lg border border-line-control p-2">
            <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-sunken">
              {preview.url && (
                <img
                  src={preview.url}
                  alt={t('Image to edit')}
                  className="size-full object-cover"
                />
              )}
            </div>
            <p className="min-w-0 flex-1 text-[12.5px] leading-5 text-secondary">
              {t('Only this image is sent for editing. The original stays as it is.')}
            </p>
            <Button variant="ghost" size="xs" disabled={preparing} onClick={onDropSource}>
              {t('Create a new one')}
            </Button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Connection')}>
            <AppSelect
              ariaLabel={t('Connection')}
              disabled={preparing}
              value={form.providerId}
              options={choices.map(({ id, name }) => ({ value: id, label: name }))}
              onValueChange={(id) => {
                const next = choices.find((item) => item.id === id)

                onChange({
                  ...form,
                  providerId: id,
                  model: next?.models.length === 1 ? next.models[0] : '',
                })
              }}
            />
          </Field>
          <Field label={t('Model')}>
            <AppSelect
              ariaLabel={t('Model')}
              disabled={!provider || preparing}
              value={form.model}
              options={(provider?.models ?? []).map((value) => ({
                value,
                label: chatImageModelLabel(value),
              }))}
              onValueChange={(model) => onChange({ ...form, model })}
            />
          </Field>
        </div>
        <Field label={source ? t('What should change') : t('What to create')}>
          <textarea
            className={`${fieldClass} resize-y py-2`}
            value={form.prompt}
            rows={4}
            disabled={preparing}
            maxLength={CHAT_IMAGE_PROMPT_LIMIT}
            placeholder={
              source
                ? t('For example: make the background blue')
                : t('For example: an orange cat reading on a sofa')
            }
            onChange={(event) => onChange({ ...form, prompt: event.target.value })}
          />
        </Field>
        <p className="flex justify-between gap-3 text-[12px] text-tertiary">
          <span>{!provider?.direct && t('1024×1024 · Low quality')}</span>
          <span className="tabular-nums">
            {form.prompt.length}/{CHAT_IMAGE_PROMPT_LIMIT}
          </span>
        </p>
      </ModalBody>
      <ModalFooter
        status={
          preparing && (
            <span role="status" className="flex items-center gap-2">
              <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
              {t('Preparing…')}
            </span>
          )
        }
      >
        <Button variant="ghost" size="sm" disabled={preparing} onClick={onBack}>
          {t('Back')}
        </Button>
        <Button size="sm" disabled={!draft || preparing} onClick={() => draft && onReview(draft)}>
          {t('Review cost')}
        </Button>
      </ModalFooter>
    </>
  )
}
