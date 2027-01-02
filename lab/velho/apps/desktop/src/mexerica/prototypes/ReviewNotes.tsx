import { useId } from 'react'

import { MAX_PAGE_MARKS } from '../../../shared/mexerica/review-images'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'
import { PrivateMediaPosition } from '../broadcast-mode/mediaLabel'

import type { PickedElement } from '../../lib/browserAnnotate'

export type PageMark = { picked: PickedElement; note: string; image: ArrayBuffer }

// A capture keeps its row, and what was shown of it, when the ones before it are removed.
const captureIds = new WeakMap<ArrayBuffer, number>()
let captures = 0

function captureId(image: ArrayBuffer) {
  const id = captureIds.get(image) ?? ++captures

  captureIds.set(image, id)

  return id
}

function Capture({ image }: { image: ArrayBuffer }) {
  const itemKey = useId()

  return (
    <PrivateMedia itemKey={itemKey} compact className="block shrink-0">
      <img
        alt=""
        className="block h-12 w-16 rounded object-contain"
        ref={(node) => {
          if (!node) return
          const src = URL.createObjectURL(new Blob([image], { type: 'image/png' }))

          node.src = src

          return () => URL.revokeObjectURL(src)
        }}
      />
    </PrivateMedia>
  )
}

export function ReviewNotes({
  notes,
  change,
  disabled,
  keep = disabled,
  pick,
  ready,
}: {
  notes: PageMark[] | null
  change: (next: PageMark[] | null) => void
  disabled: boolean
  /** Removal stays open during a drawing, to make room for it under the 5 MB. */
  keep?: boolean
  pick: () => void
  ready: () => void
}) {
  if (!notes)
    return (
      <Button size="xs" variant="secondary" disabled={disabled} onClick={() => change([])}>
        {t('Review')} · {t('Comments')}
      </Button>
    )

  return (
    <section data-private-area="" className="w-full space-y-1" aria-label={t('Comments')}>
      <div className="flex flex-wrap items-center gap-2">
        <span aria-live="polite">
          {t('Comments')} · {notes.length}/{MAX_PAGE_MARKS}
        </span>
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled || notes.length >= MAX_PAGE_MARKS}
          onClick={pick}
        >
          {t('Comment on the page')}
        </Button>
        <Button
          size="xs"
          disabled={disabled || !notes.length || notes.some((n) => !n.note.trim())}
          onClick={ready}
        >
          {t('Add to chat')}
        </Button>
        <Button size="xs" variant="ghost" disabled={disabled} onClick={() => change(null)}>
          {t('Cancel')}
        </Button>
      </div>
      <ol className="max-h-36 space-y-1 overflow-auto">
        {notes.map(({ note, image }, index) => {
          const label = t('Comment {number}', { number: String(index + 1) })

          return (
            <li key={captureId(image)} className="flex items-center gap-2">
              <span>{index + 1}</span>
              <PrivateMediaPosition value={notes.length > 1 ? index + 1 : undefined}>
                <Capture image={image} />
              </PrivateMediaPosition>
              <InputGroup className="min-w-0 flex-1">
                <InputGroupInput
                  render={<textarea rows={2} />}
                  aria-label={label}
                  value={note}
                  disabled={disabled}
                  onChange={(event) =>
                    change(
                      notes.map((row, i) =>
                        i === index ? { ...row, note: event.target.value } : row,
                      ),
                    )
                  }
                />
              </InputGroup>
              <Button
                size="xs"
                variant="ghost"
                disabled={keep}
                aria-label={`${t('Remove')} · ${label}`}
                onClick={() => change(notes.filter((_, i) => i !== index))}
              >
                {t('Remove')}
              </Button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
