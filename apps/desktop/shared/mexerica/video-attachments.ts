import type { Modality } from './model-profile/types.ts'

export const VIDEO_LIMITS = Object.freeze({ bytes: 16_000_000, durationMs: 60_000, frames: 12 })
export type VideoMime = 'video/mp4' | 'video/quicktime' | 'video/webm'
export type VideoClip = { mime: VideoMime; size: number }
export type VideoRange = VideoClip & { kind: 'video'; durationMs: number }
export type VideoMode = 'native' | 'frames' | 'omitted'
export type VideoReview = { mode: VideoMode; durationMs: number; atMs: readonly number[] }
export const videoPath = (path: string) => /\.(?:mp4|mov|webm)$/iu.test(path)
export const isVideoMime = (mime: unknown): mime is VideoMime =>
  mime === 'video/mp4' || mime === 'video/quicktime' || mime === 'video/webm'

export function validVideoRange(value: VideoRange) {
  return (
    isVideoMime(value.mime) &&
    Number.isSafeInteger(value.size) &&
    value.size > 0 &&
    value.size <= VIDEO_LIMITS.bytes &&
    Number.isSafeInteger(value.durationMs) &&
    value.durationMs > 0 &&
    value.durationMs <= VIDEO_LIMITS.durationMs
  )
}
export type VideoTransport = {
  video?: { mimeTypes: readonly string[]; bytes: number }
  image?: boolean
}

export function routeVideo(
  clip: VideoClip,
  inputs: readonly Modality[] | undefined,
  transport: VideoTransport,
): VideoMode {
  if (
    inputs?.includes('video') &&
    transport.video?.mimeTypes.includes(clip.mime) &&
    clip.size <= transport.video.bytes
  )
    return 'native'

  return inputs?.includes('image') && transport.image ? 'frames' : 'omitted'
}

export function videoDurationMs(seconds: number): number | null {
  const ms = seconds * 1000

  return Number.isFinite(ms) && ms > 0 && ms <= VIDEO_LIMITS.durationMs
    ? Math.max(1, Math.floor(ms))
    : null
}

export function frameTimes(durationMs: number): number[] {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > VIDEO_LIMITS.durationMs)
    return []
  const count = Math.min(VIDEO_LIMITS.frames, Math.max(1, Math.floor(durationMs / 1000)))

  return Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * durationMs) / count))
}

export function formatVideoTime(atMs: number) {
  const seconds = Math.floor(atMs / 1000)
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0')
  const rest = atMs % 1000
  const fraction = rest ? `.${String(rest).padStart(3, '0')}` : ''

  return `${minutes}:${String(seconds % 60).padStart(2, '0')}${fraction}`
}

type Translate = (key: string, vars?: Record<string, string | number>) => string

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
