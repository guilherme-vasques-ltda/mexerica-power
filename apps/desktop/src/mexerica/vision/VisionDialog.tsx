import { ImagePlus, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { Field } from '../connect-ai/ConnectAiParts'

import { MAX_VISION_BYTES, MAX_VISION_INSTRUCTION } from './types'

import type { VisionProvider, VisionRequest } from './types'

const formats = ['image/png', 'image/jpeg', 'image/webp']

function isImage(file: File): file is File & { type: VisionRequest['mime'] } {
  return formats.includes(file.type) && file.size > 0 && file.size <= MAX_VISION_BYTES
}

function ImagePicker({
  file,
  select,
  busy,
}: {
  file?: File
  select: (file?: File) => void
  busy: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const preview = useRef<HTMLImageElement>(null)

  useEffect(() => {
    if (!file || !preview.current) return
    const url = URL.createObjectURL(file)

    preview.current.src = url

    return () => URL.revokeObjectURL(url)
  }, [file])

  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed border-line-control p-3">
      <input
        ref={input}
        type="file"
        accept={formats.join(',')}
        hidden
        disabled={busy}
        onChange={(event) => {
          const picked = event.target.files?.[0]

          event.target.value = ''
          if (!picked) return
          if (!isImage(picked)) {
            select(undefined)

            return toast.error(t('Choose a PNG, JPEG or WebP image up to 5 MB.'))
          }
          select(picked)
        }}
      />
      {file ? (
        <img alt="" ref={preview} className="size-14 rounded-lg bg-surface-sunken object-contain" />
      ) : (
        <ImagePlus aria-hidden className="mx-2 size-6 shrink-0 text-tertiary" />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-main">{file?.name ?? t('Image')}</div>
        <div className="text-xs text-tertiary">PNG · JPEG · WebP · 5 MB</div>
      </div>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        {file ? t('Change') : t('Choose')}
      </Button>
    </div>
  )
}

export function VisionDialog({
  onClose,
  onInsert,
}: {
  onClose: () => void
  onInsert: (text: string) => void
}) {
  const [providers, setProviders] = useState<VisionProvider[]>()
  const [providerId, chooseProvider] = useState('')
  const [model, chooseModel] = useState('')
  const [file, select] = useState<File>()
  const [instruction, setInstruction] = useState(t('Describe this image.'))
  const [answer, setAnswer] = useState<string>()
  const [confirmed, confirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const active = useRef<string | null>(null)
  const provider = providers?.find((item) => item.id === providerId)
  const ready = file && isImage(file) && instruction.trim() && provider?.models.includes(model)
  const title = t('Analyze an image')

  useEffect(() => {
    let open = true

    void window.api.visionProviders().then(
      (list) => {
        if (open) setProviders(list)
      },
      (error: unknown) => {
        if (!open) return
        toast.apiError(t('Could not load connections'), error)
        onClose()
      },
    )

    return () => {
      open = false
      const requestId = active.current

      active.current = null
      if (requestId) void window.api.visionCancel(requestId).catch(() => {})
    }
  }, [onClose])

  async function analyze() {
    if (active.current || !ready || !confirmed || !file || !isImage(file)) return
    const requestId = crypto.randomUUID()

    active.current = requestId
    setBusy(true)
    try {
      const image = new Uint8Array(await file.arrayBuffer())

      if (active.current !== requestId) return
      const result = await window.api.visionAnalyze({
        requestId,
        providerId,
        model,
        instruction: instruction.trim(),
        image,
        mime: file.type,
        confirmed,
      })

      if (active.current !== requestId) return
      if (result.ok) setAnswer(result.text)
      else if (result.reason === 'unavailable') {
        toast.error(t('Connection changed. Reopen the image analysis to choose again.'))
        onClose()
      } else if (result.reason !== 'cancelled') {
        toast.error(t('Could not analyze the image.'))
      }
    } catch (error) {
      if (active.current === requestId) toast.apiError(t('Could not analyze the image.'), error)
    } finally {
      if (active.current === requestId) {
        active.current = null
        confirm(false)
        setBusy(false)
      }
    }
  }

  return (
    <Modal open onClose={onClose} title={title} width={500} closeOnBackdrop={false}>
      <div className="space-y-4 px-5 pb-5">
        {providers === undefined && <p role="status">{t('Loading…')}</p>}
        {providers?.length === 0 && (
          <p className="text-sm text-secondary">
            {t('Connect an API provider with an image model in “Connect your AI”.')}
          </p>
        )}
        {Boolean(providers?.length) && answer === undefined && (
          <>
            <ImagePicker
              file={file}
              busy={busy}
              select={(picked) => {
                confirm(false)
                select(picked)
              }}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Provider')}>
                <AppSelect
                  ariaLabel={t('Provider')}
                  disabled={busy}
                  value={providerId}
                  options={(providers ?? []).map(({ id, name, host }) => ({
                    value: id,
                    label: name,
                    description: host,
                  }))}
                  onValueChange={(id) => {
                    confirm(false)
                    chooseProvider(id)
                    chooseModel('')
                  }}
                />
              </Field>
              <Field label={t('Model')}>
                <AppSelect
                  ariaLabel={t('Model')}
                  disabled={!provider || busy}
                  value={model}
                  options={(provider?.models ?? []).map((value) => ({ value, label: value }))}
                  onValueChange={(id) => {
                    confirm(false)
                    chooseModel(id)
                  }}
                />
              </Field>
            </div>
            <Field label={t('Instructions')}>
              <textarea
                className={`${fieldClass} resize-y py-2`}
                value={instruction}
                rows={3}
                disabled={busy}
                maxLength={MAX_VISION_INSTRUCTION}
                onChange={(event) => {
                  confirm(false)
                  setInstruction(event.target.value)
                }}
              />
            </Field>
            {provider && (
              <label className="flex items-start gap-2 break-words text-xs leading-5 text-secondary">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={confirmed}
                  disabled={!ready || busy}
                  onChange={(event) => confirm(event.currentTarget.checked)}
                />
                {t(
                  'The original image and instructions will go to {host}. The provider may charge you.',
                  { host: provider.host },
                )}
              </label>
            )}
          </>
        )}
        {answer !== undefined && (
          <Field label={t('Review the text before adding it to your draft.')}>
            <textarea
              className={`${fieldClass} resize-y py-2`}
              value={answer}
              rows={8}
              onChange={(event) => setAnswer(event.target.value)}
            />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {busy ? t('Stop') : t('Cancel')}
          </Button>
          {answer !== undefined ? (
            <Button
              disabled={!answer.trim()}
              onClick={() => onInsert(`${title} · ${model}\n${answer.trim()}`)}
            >
              {t('Add to draft')}
            </Button>
          ) : (
            Boolean(providers?.length) && (
              <Button disabled={!ready || !confirmed || busy} onClick={() => void analyze()}>
                {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
                {busy ? t('Sending…') : t('Send for analysis')}
              </Button>
            )
          )}
        </div>
      </div>
    </Modal>
  )
}
