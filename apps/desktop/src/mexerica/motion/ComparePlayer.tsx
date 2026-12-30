import { X } from 'lucide-react'
import { useImperativeHandle, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { compareRange, comparisonScenes } from './comparison'
import { CutPlayer } from './CutPlayer'

import type { Cut } from './media/cut'
import type { Production } from './production'
import type { ReviewPlayback } from '../video-review/frames'
import type { ComponentProps } from 'react'

export function CompareScene({
  cut,
  before,
  plan,
  scene,
  close,
  playback,
}: {
  cut: Cut
  before: Production
  plan: Production
  scene: number
  close?: () => void
  playback?: ComponentProps<typeof CutPlayer>['playback']
}) {
  const [after, setAfter] = useState(true)
  const [blending, blend] = useState(false)
  const range = compareRange(plan.cenas[scene], plan.segundos, before.cenas[scene])

  return (
    <div className="space-y-2" data-motion-compare="">
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label={t('Compare versions')}
      >
        {[false, true].map((next) => (
          <Button
            key={String(next)}
            variant={next === after ? 'secondary' : 'ghost'}
            size="xs"
            aria-pressed={next === after}
            onClick={() => {
              blend(false)
              setAfter(next)
            }}
          >
            {next ? `B · ${t('After')}` : `A · ${t('Before')}`}
          </Button>
        ))}
        {close && <IconButton size="sm" icon={<X />} label={t('Close')} onClick={close} />}
      </div>
      <CutPlayer
        cut={cut}
        plan={after ? plan : before}
        range={range}
        jump={range}
        playback={playback}
        compare={
          before.formato === plan.formato
            ? { other: after ? before : plan, blending, blend }
            : undefined
        }
      />
    </div>
  )
}

export function ComparePlayer({
  scene,
  before,
  playback,
  ...props
}: ComponentProps<typeof CutPlayer> & { scene: number; before?: Production }) {
  const [comparing, compare] = useState(false)
  const [resume, setResume] = useState<{ at: number }>()
  const player = useRef<ReviewPlayback>(null)
  const changed = before && comparisonScenes(before, props.plan).includes(scene)

  useImperativeHandle(playback, () => ({
    mark: () => player.current?.mark(),
    frame: () => player.current?.frame?.() ?? null,
    seek: (at) => {
      if (before && changed && comparing) {
        const range = compareRange(
          props.plan.cenas[scene],
          props.plan.segundos,
          before.cenas[scene],
        )

        if (at < range.start || at > range.end) {
          setResume({ at })
          compare(false)

          return
        }
      }
      player.current?.seek(at)
    },
  }))

  if (before && changed && comparing)
    return (
      <CompareScene
        cut={props.cut}
        before={before}
        plan={props.plan}
        scene={scene}
        playback={player}
        close={() => compare(false)}
      />
    )

  return (
    <div className="space-y-1">
      <CutPlayer {...props} playback={player} jump={resume ?? props.jump} />
      {changed && (
        <Button size="xs" variant="secondary" onClick={() => compare(true)}>
          {t('Compare versions')}
        </Button>
      )}
    </div>
  )
}
