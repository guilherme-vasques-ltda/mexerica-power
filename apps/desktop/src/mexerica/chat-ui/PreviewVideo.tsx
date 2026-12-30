import { useContext, useImperativeHandle, useRef, useState } from 'react'

import { VisualizePromptContext } from '../../components/agent/visualize/visualizePromptContext'
import { t } from '../../i18n'
import { VideoReview } from '../video-review/VideoReview'

import type { ReviewPlayback } from '../video-review/frames'

/** Keep native playback and the viewer's existing, permission-aware download control. */
export function PreviewVideo({
  src,
  name,
  onReviewed,
}: {
  src: string
  name?: string
  onReviewed?: () => void
}) {
  const [missing, setMissing] = useState(false)
  const [ready, setReady] = useState(false)
  const [picture, setPicture] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const playback = useRef<ReviewPlayback>(null)
  const draft = useContext(VisualizePromptContext)
  const measure = (video: HTMLVideoElement) => {
    const hasPicture = video.videoWidth > 0 && video.videoHeight > 0

    setMissing(video.readyState >= 2 && !hasPicture)
    setReady(video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0)
    setPicture(hasPicture)
  }

  useImperativeHandle(
    playback,
    () => ({
      mark: () => {
        video.current?.pause()

        return video.current?.currentTime
      },
      seek: (time) => {
        if (!video.current) return
        video.current.pause()
        video.current.currentTime = time
      },
      frame: () =>
        video.current && video.current.readyState >= 2 && !video.current.seeking
          ? video.current
          : null,
    }),
    [],
  )

  return (
    <div className="relative flex max-h-full max-w-full flex-col">
      <video
        ref={video}
        src={src}
        controls
        autoPlay
        className="min-h-0 max-w-full rounded-lg bg-black object-contain shadow-2xl"
        onLoadedMetadata={(e) => measure(e.currentTarget)}
        onLoadedData={(e) => measure(e.currentTarget)}
        onPlaying={(e) => measure(e.currentTarget)}
        onResize={(e) => measure(e.currentTarget)}
        onError={() => setReady(false)}
      />
      {missing && (
        <p role="status" className="rounded-md bg-surface-raised px-3 py-2 text-[13px] text-main">
          {t('No picture here. You can still listen to the video.')}
        </p>
      )}
      {draft && name && onReviewed && (
        <VideoReview
          name={name}
          playback={playback}
          append={draft.insert}
          onAdded={onReviewed}
          ready={ready}
          canCapture={picture}
        />
      )}
    </div>
  )
}
