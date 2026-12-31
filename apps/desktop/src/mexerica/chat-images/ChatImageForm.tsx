import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { CHAT_IMAGE_PROMPT_LIMIT } from '../../../shared/mexerica/chat-images'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { Field } from '../connect-ai/ConnectAiParts'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { ChatImageOutputControls, ChatImageReferenceControls } from './ChatImageAdvancedControls'
import { ChatImageQualitySelect } from './ChatImageQualitySelect'
import { chatImageModelLabel } from './chatImageCopy'
import { chatImageAdvancedRequest, chatImageRequest } from './chatImageDraft'
import { ChatImageReferencePicker } from './ChatImageReferencePicker'
import { useChatImageUrl } from './useChatImageUrl'

import type {
  ChatImageAttachment,
  ChatImageDirectOption,
  ChatImageModel,
  ChatImageProvider,
  ChatImageScope,
} from '../../../shared/mexerica/chat-images'
import type { ChatImageReferenceItem } from './ChatImageAdvancedControls'
import type { ChatImageChoice } from './chatImageDirect'
import type { ChatImageFormValue, ChatImageRequest } from './chatImageDraft'
import type { useChatImageReferences } from './useChatImageReferences'

export function ChatImageForm({
  scope,
  providers,
  offers,
  choices,
  source,
  gallery,
  references,
  form,
  canCreate,
  preparing,
  onChange,
  onBack,
  onDropSource,
  onCancelPrepare,
  onReview,
}: {
  scope: ChatImageScope
  providers: ChatImageProvider[]
  offers: ChatImageDirectOption[]
  choices: ChatImageChoice[]
  source: ChatImageAttachment | undefined
  gallery: readonly ChatImageReferenceItem[]
  references: ReturnType<typeof useChatImageReferences>
  form: ChatImageFormValue
  canCreate: boolean
  preparing: boolean
  onChange: (form: ChatImageFormValue) => void
  onBack: () => void
  onDropSource: () => void
  onCancelPrepare: () => void
  onReview: (request: ChatImageRequest) => void
}) {
  const [galleryOpen, setGalleryOpen] = useState(false)
  const provider = choices.find((item) => item.id === form.providerId)
  const caps =
    typeof window.api.imageStudioAdvancedPrepare === 'function'
      ? providers.find(({ id }) => id === form.providerId)?.capabilities?.[
          form.model as ChatImageModel
        ]
      : undefined
  const edit = caps?.find(({ operation }) => operation === 'edit')
  const output = caps?.find(
    ({ operation }) => operation === (references.items.length ? 'edit' : 'create'),
  )
  const directQuality = provider?.direct
    ? offers.find(
        (offer) =>
          offer.providerId === form.providerId &&
          offer.model === form.model &&
          offer.operation === (source ? 'edit' : 'create'),
      )?.qualities
    : undefined
  const compatible = source
    ? references.items.length === 1 &&
      references.items[0].kind === 'gallery' &&
      references.items[0].id === source.id
    : !references.items.length
  const draft =
    canCreate &&
    (caps
      ? chatImageAdvancedRequest(form, providers, references.items, references.output)
      : compatible && chatImageRequest(form, providers, offers, source, references.output))
  const preview = useChatImageUrl(scope, !caps && compatible ? source?.id : undefined)
  const disabled = preparing || references.picking

  return (
    <>
      <ModalBody className="space-y-4">
        {source && !caps && compatible && (
          <div className="flex items-center gap-3 rounded-lg border border-line-control p-2">
            <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-sunken">
              {preview.url && (
                <PrivateMedia itemKey={source.id} compact className="block size-full">
                  <img
                    src={preview.url}
                    alt={t('Image to edit')}
                    className="size-full object-cover"
                  />
                </PrivateMedia>
              )}
            </div>
            <p className="min-w-0 flex-1 text-[12.5px] leading-5 text-secondary">
              {t('Only this image is sent for editing. The original stays as it is.')}
            </p>
            <Button variant="ghost" size="xs" disabled={disabled} onClick={onDropSource}>
              {t('Create a new one')}
            </Button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Connection')}>
            <AppSelect
              ariaLabel={t('Connection')}
              disabled={disabled}
              value={form.providerId}
              options={choices.map(({ id, name }) => ({ value: id, label: name }))}
              onValueChange={(id) => {
                const next = choices.find((item) => item.id === id)

                references.setOutput({ ...references.output, quality: undefined })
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
              disabled={!provider || disabled}
              value={form.model}
              options={(provider?.models ?? []).map((value) => ({
                value,
                label: chatImageModelLabel(value),
              }))}
              onValueChange={(model) => {
                references.setOutput({ ...references.output, quality: undefined })
                onChange({ ...form, model })
              }}
            />
          </Field>
        </div>
        {(edit || !compatible) && (
          <ChatImageReferenceControls
            scope={scope}
            references={references.items}
            maxReferences={edit?.maxReferences ?? (source ? 1 : 0)}
            disabled={disabled}
            onChange={(items) => {
              references.change(items)
              if (source && !items.some(({ id, kind }) => id === source.id && kind === 'gallery'))
                onDropSource()
            }}
            onChooseGallery={
              edit && gallery.length ? () => setGalleryOpen(!galleryOpen) : undefined
            }
            onChooseFiles={
              edit && window.api.imageStudioChooseFiles
                ? () => void references.pick(edit.maxReferences)
                : undefined
            }
            galleryExpanded={galleryOpen}
          />
        )}
        {edit && galleryOpen && gallery.length > 0 && (
          <ChatImageReferencePicker
            scope={scope}
            items={gallery}
            selected={references.items}
            limit={edit.maxReferences}
            disabled={disabled}
            onToggle={(item, active) => {
              if (active) {
                references.change(
                  references.items.filter(({ id, kind }) => id !== item.id || kind !== item.kind),
                )
                if (item.id === source?.id) onDropSource()
              } else references.add(item, edit.maxReferences)
            }}
          />
        )}
        {output && (
          <ChatImageOutputControls
            capabilities={output}
            value={references.output}
            disabled={disabled}
            onChange={references.setOutput}
          />
        )}
        {directQuality && compatible && (
          <ChatImageQualitySelect
            qualities={directQuality}
            value={references.output.quality}
            disabled={disabled}
            onChange={(quality) => references.setOutput({ ...references.output, quality })}
          />
        )}
        <Field label={references.items.length ? t('What should change') : t('What to create')}>
          <textarea
            className={`${fieldClass} resize-y py-2`}
            value={form.prompt}
            rows={4}
            disabled={disabled}
            maxLength={CHAT_IMAGE_PROMPT_LIMIT}
            placeholder={
              references.items.length
                ? t('For example: make the background blue')
                : t('For example: an orange cat reading on a sofa')
            }
            onChange={(event) => onChange({ ...form, prompt: event.target.value })}
          />
        </Field>
        <p className="flex justify-between gap-3 text-[12px] text-tertiary">
          <span>
            {!provider?.direct &&
              (!caps
                ? t('1024×1024 · Low quality')
                : !output?.qualityByResolution && t('Low quality'))}
          </span>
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
        <Button
          variant="ghost"
          size="sm"
          disabled={references.picking}
          onClick={preparing ? onCancelPrepare : onBack}
        >
          {preparing ? t('Cancel') : t('Back')}
        </Button>
        <Button size="sm" disabled={!draft || disabled} onClick={() => draft && onReview(draft)}>
          {t('Review cost')}
        </Button>
      </ModalFooter>
    </>
  )
}
