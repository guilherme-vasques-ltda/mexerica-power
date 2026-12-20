// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMemo, useState } from 'react'

import { ArtifactFrame } from '../../components/agent/artifacts/ArtifactFrame'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { useElementSize } from '../../grafana/useElementSize'
import { t } from '../../i18n'
import { editableText, editScreen } from '../editScreen'
import { reviewPaths } from '../reviewPaths'

import { playFitScale } from './playFit'

import type { DesignFrame, DesignPage } from '../schema'

export function ReviewPreview({
  frame,
  label,
  paths,
  destinations,
}: {
  frame: DesignFrame
  label: string
  destinations?: { id: string; title: string }[]
  paths?: { target: string; title: string; label: string }[]
}) {
  const outcomes = useMemo(
    () => (paths ? reviewPaths(frame.html, paths, destinations ?? [], document) : []),
    [frame.html, paths, destinations],
  )
  const { ref, width, height } = useElementSize<HTMLDivElement>()
  const scale = playFitScale(frame, { width, height })

  return (
    <figure className="min-w-0 flex-1">
      <figcaption className="mb-2 truncate text-center font-medium">
        {label} · {frame.title}
      </figcaption>
      <div
        ref={ref}
        className="flex h-[min(50vh,420px)] items-center justify-center overflow-hidden rounded-lg bg-surface-sunken"
      >
        <div
          className="shrink-0 overflow-hidden rounded-lg bg-white shadow-sm"
          style={{ width: frame.width * scale, height: frame.height * scale }}
        >
          <div
            style={{
              width: frame.width,
              height: frame.height,
              transformOrigin: 'top left',
              transform: `scale(${String(scale)})`,
            }}
          >
            <ArtifactFrame
              simulation
              html={frame.html}
              title={`${label} · ${frame.title}`}
              className="h-full w-full"
            />
          </div>
        </div>
      </div>
      {outcomes.map((path, i) => (
        <p key={i} className="mt-1 break-words text-xs text-secondary">
          {path.label || t('Next')} → {path.title || t('Unavailable')}
        </p>
      ))}
    </figure>
  )
}

type Props = {
  busy: boolean
  readOnly: boolean
  frame: DesignFrame
  page: DesignPage
  save: (page: DesignPage) => void
  cancel: () => void
}
export function ScreenContent({ busy, readOnly, frame, page, save, cancel }: Props) {
  const [fields, setFields] = useState(() => editableText(frame.html, document))
  const [newLinkId] = useState(() => crypto.randomUUID())
  const screens = page.objects.filter((o) => o.type === 'frame')
  const draft = editScreen(page, frame, fields, document, newLinkId)
  const preview =
    draft.objects.find((o): o is DesignFrame => o.type === 'frame' && o.id === frame.id) ?? frame
  const valid = preview.html.length <= 400000 && fields.every((f) => f.text.trim())

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ReviewPreview frame={preview} label={t('Preview')} />
      <div className="space-y-3">
        {!fields.length && <p>{t('Ask Mexerica to edit this content.')}</p>}
        {fields.map((field, i) => (
          <div key={field.offset} className="space-y-1">
            <label className="block text-xs text-secondary">
              {t('Text')} {i + 1}
              <input
                className={`${fieldClass} mt-1 h-9`}
                value={field.text}
                readOnly={busy || readOnly}
                maxLength={field.target === null ? 2000 : 200}
                onChange={(e) =>
                  setFields(
                    fields.map((f, index) => (index === i ? { ...f, text: e.target.value } : f)),
                  )
                }
              />
            </label>
            {field.target !== null && (
              <AppSelect
                ariaLabel={t('Destination')}
                size="sm"
                placeholder={t('Destination')}
                value={field.target}
                disabled={busy || readOnly}
                options={screens.map((s) => ({ label: s.title, value: s.id }))}
                onValueChange={(target) =>
                  setFields(fields.map((f, index) => (index === i ? { ...f, target } : f)))
                }
              />
            )}
          </div>
        ))}
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={cancel}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={busy || readOnly || !valid || preview.html === frame.html}
            onClick={() => save(draft)}
          >
            {t('Save')}
          </Button>
        </div>
      </div>
    </div>
  )
}
