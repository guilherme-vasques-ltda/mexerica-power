// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

import type { PickedElement } from '../../lib/browserAnnotate'

const GAP = 8

/** Comment input drawn by the host over the page, next to the picked element. */
export function BrowserCommentBox({
  rect,
  version,
  collecting,
  zoom = 1,
  saving,
  onSave,
  onCancel,
}: {
  version?: number
  collecting?: boolean
  zoom?: number
  saving?: boolean
  rect: PickedElement['rect']
  onSave: (note: string) => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLFormElement>(null)
  const [note, setNote] = useState('')
  const [position, setPosition] = useState({ left: rect.x, top: rect.y + rect.height + GAP })

  useLayoutEffect(() => {
    const box = ref.current
    const area = box?.parentElement

    if (!box || !area) return
    const maxLeft = area.clientWidth - box.offsetWidth - GAP
    const maxTop = area.clientHeight - box.offsetHeight - GAP
    const below = (rect.y + rect.height) * zoom + GAP
    const above = rect.y * zoom - box.offsetHeight - GAP

    setPosition({
      left: Math.max(GAP, Math.min(rect.x * zoom, maxLeft)),
      top: below <= maxTop ? below : Math.max(GAP, Math.min(above, maxTop)),
    })
  }, [rect, zoom])

  const submit = () => {
    if (note.trim()) onSave(note)
  }

  return (
    <InputGroup
      render={<form ref={ref} />}
      className="absolute z-10 w-72 rounded-lg border border-line-control bg-surface-sheet p-2 shadow-lg"
      style={position}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {version && (
        <span className="text-xs text-secondary">
          {t('Version {version}', { version: String(version) })}
        </span>
      )}
      <InputGroupInput
        readOnly={saving}
        render={<textarea rows={2} />}
        autoFocus
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !saving) onCancel()
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            submit()
          }
        }}
        placeholder={t('What should change here?')}
        aria-label={t('Comment')}
        className="w-full resize-none text-xs text-main placeholder:text-tertiary"
      />
      <div className="mt-1 flex justify-end gap-1">
        <Button size="xs" variant="ghost" disabled={saving} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="xs" type="submit" disabled={saving || !note.trim()}>
          {collecting ? t('Add comment') : version ? t('Add to chat') : t('Comment')}
        </Button>
      </div>
    </InputGroup>
  )
}
