import { formatVideoTime } from '../../../shared/mexerica/video-attachments.ts'

import type { VideoMode, VideoReview } from '../../../shared/mexerica/video-attachments.ts'

type Translate = (key: string, vars?: Record<string, string | number>) => string

export function videoConsentNotice(mode: VideoMode, t: Translate, provider?: string) {
  if (mode === 'omitted') return t('Only the text will be sent. The video stays on this device.')
  if (!provider) return ''
  if (mode === 'native')
    return t(
      '{provider} will receive the full video, including audio if present. A copy will stay on this device.',
      { provider },
    )

  return t(
    '{provider} will receive only still images from the video, without audio. The original stays on this device.',
    { provider },
  )
}

export function videoModeLabel({ mode, atMs }: VideoReview, t: Translate, locale: string) {
  if (mode === 'native') return t('Full video')
  if (mode === 'omitted') return t('Video not sent to the AI')
  if (atMs.length === 1) return t('1 frame, no audio')

  return t('{count} frames, no audio', { count: new Intl.NumberFormat(locale).format(atMs.length) })
}

export function videoTimeLine({ mode, atMs, durationMs }: VideoReview, t: Translate) {
  if (mode === 'frames')
    return t('Frame times: {times}', { times: atMs.map(formatVideoTime).join(' · ') })
  if (mode === 'native')
    return t('Recording length: {length}', { length: formatVideoTime(durationMs) })

  return ''
}
