import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { VideoReview } from '../video-review/VideoReview'

import { ComparePlayer } from './ComparePlayer'

import type { VisualizePromptActions } from '../../components/agent/visualize/visualizePromptContext'
import type { ReviewPlayback } from '../video-review/frames'
import type { ComponentProps } from 'react'

export function CutReviewPlayer({
  append,
  jump,
  ...player
}: ComponentProps<typeof ComparePlayer> & {
  append: VisualizePromptActions['insert']
  jump: { key: number; at: number }
}) {
  const playback = useRef<ReviewPlayback>(null)
  const [revision, setRevision] = useState({ plan: player.plan, number: 1 })

  if (revision.plan !== player.plan) setRevision({ plan: player.plan, number: revision.number + 1 })

  return (
    <div className="space-y-2">
      <ComparePlayer
        {...player}
        key={jump.key}
        jump={jump}
        playback={playback}
        reviewVersion={`${t('Version')} ${revision.number}`}
      />
      <VideoReview name={player.plan.objetivo} playback={playback} append={append} canCapture />
    </div>
  )
}
