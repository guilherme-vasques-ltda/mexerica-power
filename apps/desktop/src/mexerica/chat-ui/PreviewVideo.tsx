import { useState } from 'react'

import { t } from '../../i18n'

/** Keep native playback and the viewer's existing, permission-aware download control. */
export function PreviewVideo({ src }: { src: string }) {
  const [missing, setMissing] = useState(false)
  const measure = (video: HTMLVideoElement) => {
    setMissing(video.readyState >= 2 && (video.videoWidth === 0 || video.videoHeight === 0))
  }

  return (
    <div className="relative flex max-h-full max-w-full flex-col">
      <video
        src={src}
        controls
        autoPlay
        className="min-h-0 max-w-full rounded-lg bg-black shadow-2xl"
        onLoadedData={(e) => measure(e.currentTarget)}
        onPlaying={(e) => measure(e.currentTarget)}
        onResize={(e) => measure(e.currentTarget)}
      />
      {missing && (
        <p role="status" className="rounded-md bg-surface-raised px-3 py-2 text-[13px] text-main">
          {t('No picture here. You can still listen to the video.')}
        </p>
      )}
    </div>
  )
}
