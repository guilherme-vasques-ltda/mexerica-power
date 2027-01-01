import { Image } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { PrivateMedia, PrivateMediaToggle } from '../broadcast-mode/PrivateMedia'

import type { ChatImageReference } from '../../../shared/mexerica/chat-image-advanced'
import type { ChatImageScope } from '../../../shared/mexerica/chat-images'
import type { ChatImageReferenceItem } from './ChatImageAdvancedControls'

export function ChatImageReferenceThumb({
  reference: { id, kind, previewUrl },
  scope,
}: {
  reference: ChatImageReferenceItem
  scope?: ChatImageScope
}) {
  const teamId = scope?.teamId
  const sessionId = scope?.sessionId
  const [thumb, setThumb] = useState<{ key: string; url: string }>()
  const key = JSON.stringify([teamId, sessionId, kind, id])

  useEffect(() => {
    const read = window.api?.imageStudioReferencePreview

    if (!teamId || !sessionId || previewUrl || !read) return
    let active = true
    let url: string | undefined

    void read({ teamId, sessionId }, { kind, id })
      .then((image) => {
        if (!active || !image?.bytes.byteLength) return
        url = URL.createObjectURL(new Blob([image.bytes], { type: image.mime }))
        setThumb({ key, url })
      })
      .catch(() => {})

    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, kind, teamId, sessionId, previewUrl, key])
  const image = previewUrl ?? (thumb?.key === key ? thumb.url : undefined)

  return (
    <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-muted text-tertiary">
      {image ? (
        <PrivateMedia itemKey={id} toggle={false} inert={false} className="block size-full">
          <img className="size-full object-cover" src={image} alt="" />
        </PrivateMedia>
      ) : (
        <Image className="size-3.5" aria-hidden />
      )}
    </span>
  )
}

export function ChatImageReferencePicker({
  scope,
  items,
  selected,
  limit,
  disabled,
  onToggle,
}: {
  scope: ChatImageScope
  items: readonly ChatImageReferenceItem[]
  selected: readonly ChatImageReference[]
  limit: number
  disabled: boolean
  onToggle: (item: ChatImageReferenceItem, active: boolean) => void
}) {
  const label = useId()

  return (
    <section
      className="space-y-2 rounded-lg border border-line-control p-2"
      aria-labelledby={label}
    >
      <h3 id={label} className="text-[12.5px] text-secondary">
        {t('Choose from conversation')}
      </h3>
      <ul className="grid max-h-48 grid-cols-2 gap-1 overflow-y-auto">
        {items.map((item) => {
          const active = selected.some(({ kind, id }) => kind === item.kind && id === item.id)

          return (
            <li key={item.id} className="flex min-w-0 items-center gap-1">
              <Button
                className="h-auto w-full justify-start gap-2 py-1"
                variant={active ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={active}
                disabled={disabled || (!active && selected.length >= limit)}
                onClick={() => onToggle(item, active)}
              >
                <ChatImageReferenceThumb scope={scope} reference={item} />
                <span className="truncate">{item.label}</span>
              </Button>
              {/* Beside the row: a button cannot hold another. */}
              <PrivateMediaToggle
                itemKey={item.id}
                coverClassName="static h-8 min-h-0 w-8 min-w-0 shrink-0"
                revealedClassName="static shrink-0"
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
