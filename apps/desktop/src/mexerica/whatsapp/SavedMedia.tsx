import { Download, FileText, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { size as sizeText } from '../files/labels'
import { downloadBotFile } from '../files/use-bot-files'
import { deviceOff } from '../files/use-storage-place'

import { shownType } from './media'
import { ReadFailed } from './ReadFailed'
import { waText } from './texts'
import { useMediaUrl } from './use-media'

import type { MediaKind } from './messages'
import type { RefObject } from 'react'

export type SavedFile = {
  fileId: string
  name: string | null
  size: number | null
  contentType: string | null
}

/** A photo shows by itself up to this size; a larger one waits for a click, like audio and video. */
const IMAGE_AUTO_MAX = 8 * 1000 * 1000

/**
 * A media saved in the bot's storage: a photo shown while on screen, an audio or video played on
 * request, a document only downloaded. Its bytes come from the bot's storage, only in memory.
 */
export function SavedMedia(props: {
  teamId: string
  bot: string
  kind: MediaKind
  file: SavedFile
}) {
  const ref = useRef<HTMLDivElement>(null)
  const visible = useVisible(ref)

  return (
    <div ref={ref}>
      <SavedMediaShown {...props} visible={visible} />
    </div>
  )
}

/** Whether the element is on screen, or near it; without the observer, always. */
function useVisible(ref: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    const element = ref.current

    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry?.isIntersecting ?? false),
      { rootMargin: '200px' },
    )

    observer.observe(element)

    return () => observer.disconnect()
  }, [ref])

  return visible
}

function SavedMediaShown({
  teamId,
  bot,
  kind,
  file,
  visible,
}: {
  teamId: string
  bot: string
  kind: MediaKind
  file: SavedFile
  visible: boolean
}) {
  const type = shownType(kind, file.contentType)
  const auto = kind === 'image' && (file.size ?? Infinity) <= IMAGE_AUTO_MAX
  const [asked, setAsked] = useState(false)
  // A photo on screen loads by itself and is let go off screen; one asked for stays.
  const wanted = (auto && visible) || asked
  const { shown, retry } = useMediaUrl(teamId, bot, file.fileId, type, wanted)
  const name = file.name ?? waText.mediaFile()
  const download = (
    <Button
      size="xs"
      variant="ghost"
      aria-label={waText.downloadMedia(name)}
      onClick={() => downloadBotFile(teamId, bot, file.fileId, name)}
    >
      <Download className="size-3.5" strokeWidth={1.8} />
      {kind === 'document' && waText.download()}
    </Button>
  )
  const about = (
    <span className="min-w-0 flex-1 truncate text-xs text-secondary">
      {name}
      {file.size !== null && ` · ${sizeText(file.size)}`}
    </span>
  )

  if (!type || shown.state === 'too_big')
    return (
      <div className="flex items-center gap-2">
        <FileText className="size-4 shrink-0 text-secondary" strokeWidth={1.8} />
        {about}
        {download}
      </div>
    )
  if (shown.state === 'failed')
    return (
      <ReadFailed
        text={deviceOff(shown.error) ? waText.mediaDeviceOff() : waText.mediaReadFailed()}
        onRetry={retry}
      />
    )
  if (shown.state !== 'ready')
    return (
      <div className="flex items-center gap-2">
        {wanted || auto ? (
          <span className="flex-1 text-xs text-secondary">{waText.mediaLoading()}</span>
        ) : (
          <Button size="xs" variant="secondary" onClick={() => setAsked(true)}>
            <Play className="size-3.5" strokeWidth={1.8} />
            {kind === 'image' ? waText.showMedia() : waText.playMedia()}
          </Button>
        )}
        {!(wanted || auto) && about}
        {download}
      </div>
    )

  const { url } = shown

  return (
    <div className="space-y-1">
      {kind === 'image' && <img src={url} alt={name} className="max-h-64 max-w-full rounded" />}
      {kind === 'audio' && <audio src={url} controls autoPlay={asked} className="w-64" />}
      {kind === 'video' && (
        <video src={url} controls autoPlay={asked} className="max-h-64 max-w-full rounded" />
      )}
      <div className="flex items-center gap-2">
        {about}
        {download}
      </div>
    </div>
  )
}
