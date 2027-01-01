import { useRef } from 'react'

import { versionLabel } from '../video-review/reviewStore'
import { VideoReview } from '../video-review/VideoReview'

import { ComparePlayer } from './ComparePlayer'

import type { VisualizePromptActions } from '../../components/agent/visualize/visualizePromptContext'
import type { ReviewPlayback } from '../video-review/frames'
import type { ComponentProps } from 'react'

export function CutReviewPlayer({
  review,
  append,
  jump,
  ...player
}: ComponentProps<typeof ComparePlayer> & {
  review: string
  append: VisualizePromptActions['insert']
  jump: { key: number; at: number }
}) {
  const playback = useRef<ReviewPlayback>(null)

  return (
    <div className="space-y-2">
      <ComparePlayer
        {...player}
        key={jump.key}
        jump={jump}
        playback={playback}
        reviewVersion={(plan) => versionLabel(review, plan)}
      />
      <VideoReview
        review={review}
        name={player.plan.objetivo}
        playback={playback}
        append={append}
        canCapture
      />
    </div>
  )
}
