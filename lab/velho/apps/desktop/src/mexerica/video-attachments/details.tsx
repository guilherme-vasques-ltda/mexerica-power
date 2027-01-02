import { Film } from 'lucide-react'

import { locale, t } from '../../i18n'
import { formatSize } from '../files/contract'

import {
  videoConsentNotice,
  videoModeLabel,
  videoTimeLine,
} from '../../../shared/mexerica/video-attachment-copy'

import type { VideoReview } from '../../../shared/mexerica/video-attachments'

function noteFor({ mode }: VideoReview, afterSend: boolean, provider?: string) {
  if (!afterSend) return videoConsentNotice(mode, t, provider)
  if (mode === 'omitted') return t('The original stays on this device.')
  if (mode === 'frames') return t('Only parts of the video were sent.')

  return t('There is no confirmation that the AI read all of it.')
}

export function VideoAttachmentDetails({
  name,
  size,
  review,
  provider,
  afterSend = false,
}: {
  name: string
  size?: number
  review: VideoReview
  provider?: string
  afterSend?: boolean
}) {
  return (
    <div className="flex min-w-0 items-start gap-2 py-2">
      <Film aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-tertiary" />
      <div className="min-w-0 space-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <bdi className="max-w-full truncate text-[13px] text-main" title={name}>
            {name}
          </bdi>
          {size !== undefined && (
            <span className="shrink-0 text-[12px] text-tertiary">{formatSize(size, locale)}</span>
          )}
        </div>
        <p className="text-[12px] font-medium text-secondary">
          {videoModeLabel(review, t, locale)}
        </p>
        {review.mode !== 'omitted' && (
          <p className="text-[12px] text-tertiary">{videoTimeLine(review, t)}</p>
        )}
        <p
          className={
            afterSend && review.mode !== 'omitted'
              ? 'text-[12px] text-status-warning'
              : 'text-[12px] text-tertiary'
          }
        >
          {noteFor(review, afterSend, provider)}
        </p>
      </div>
    </div>
  )
}
