import { Slider } from '@base-ui/react/slider'
import { Pause, Play } from 'lucide-react'
import { useEffect, useImperativeHandle, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { paintMotion } from './art'
import { cuts, poster, scenes } from './script'

import type { MotionPlan } from './script'
import type { ReviewPlayback } from '../video-review/frames'
import type { RefObject } from 'react'

type Film = { plan: MotionPlan; image?: HTMLImageElement }
export function Still({
  plan,
  image,
  time,
  large,
  canvas,
}: Film & { time: number; large?: boolean; canvas?: RefObject<HTMLCanvasElement | null> }) {
  const own = useRef<HTMLCanvasElement>(null)
  const ref = canvas ?? own

  useEffect(() => {
    if (ref.current) paintMotion(ref.current, time, plan, image)
  }, [time, plan, image, ref])

  return (
    <canvas
      ref={ref}
      width={large ? 540 : 270}
      height={large ? 960 : 480}
      aria-label={plan.marca + ' · ' + plan.versao}
      className="aspect-[9/16] h-auto w-full rounded-xl"
    />
  )
}

export function Storyboard({
  plan,
  image,
  choose,
  edit,
}: Film & { choose?: (version: 'A' | 'B') => void; edit: (index: number) => void }) {
  const labels = [t('Opening'), t('Highlight'), t('Closing')]

  return choose ? (
    <div className="mx-auto grid w-full max-w-[min(100%,56vh)] grid-cols-2 gap-3">
      {(['A', 'B'] as const).map((version) => (
        <div className="flex min-w-0 flex-col gap-3" key={version}>
          <Still
            plan={{ ...plan, versao: version }}
            image={image}
            time={poster[0] * plan.segundos}
          />
          <Button
            size="sm"
            aria-pressed={plan.versao === version}
            variant={plan.versao === version ? 'primary' : 'secondary'}
            onClick={() => choose(version)}
          >
            {t('Choose')} {version}
          </Button>
        </div>
      ))}
    </div>
  ) : (
    <div className="grid grid-cols-3 gap-2">
      {scenes.map((key, i) => (
        <div key={key} className="flex min-w-0 flex-col gap-2">
          <span className="text-xs font-medium text-secondary">{labels[i]}</span>
          <Still plan={plan} image={image} time={poster[i] * plan.segundos} />
          <span dir="ltr" className="text-[11px] tabular-nums text-tertiary">
            {+(cuts[i] * plan.segundos).toFixed(2)} – {+(cuts[i + 1] * plan.segundos).toFixed(2)} s
          </span>
          <p dir="auto" className="flex-1 break-words text-[13px]">
            {plan[key]}
          </p>
          <Button size="sm" variant="secondary" onClick={() => edit(i)}>
            {t('Edit')}
          </Button>
        </div>
      ))}
    </div>
  )
}

export function Preview({
  plan,
  image,
  sound,
  start = 0,
  compact = false,
  playback,
  reviewVersion,
}: Film & {
  sound?: Blob
  start?: number
  compact?: boolean
  playback?: RefObject<ReviewPlayback | null>
  reviewVersion?: (plan: MotionPlan) => string
}) {
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(poster[start])
  const origin = useRef(0)
  const audio = useRef<HTMLAudioElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const time = position * plan.segundos
  const scene = position < cuts[1] ? 0 : position < cuts[2] ? 1 : 2

  useEffect(() => {
    const el = audio.current

    if (!el || !sound) return
    const url = URL.createObjectURL(sound)

    el.src = url

    return () => {
      el.pause()
      el.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [sound])
  useEffect(() => {
    const el = audio.current

    if (!playing) return
    let frame = 0
    const step = (now: number) => {
      const p = (now - origin.current) / (1000 * plan.segundos)

      setPosition(Math.max(0, Math.min(1, p)))
      if (p >= 1) setPlaying(false)
      else frame = requestAnimationFrame(step)
    }

    frame = requestAnimationFrame(step)

    return () => {
      cancelAnimationFrame(frame)
      el?.pause()
    }
  }, [playing, plan.segundos])
  function toggle() {
    if (playing) {
      setPlaying(false)

      return
    }
    const at = position >= 0.999 ? 0 : time
    const el = audio.current

    if (el && sound) {
      el.currentTime = at
      void el.play().catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError'))
          toast.apiError(t('Could not load the media'), error)
      })
    }
    origin.current = performance.now() - at * 1000
    setPlaying(true)
  }
  function seek(p: number) {
    setPlaying(false)
    setPosition(p)
  }

  useImperativeHandle(playback, () => ({
    mark: () => {
      setPlaying(false)

      return time
    },
    seek: (seconds) => seek(Math.min(1, Math.max(0, seconds / plan.segundos))),
    frame: () => canvas.current,
    source: () => ({
      key: plan,
      label: [plan.marca, plan.versao, reviewVersion?.(plan)].filter(Boolean).join(' · '),
    }),
  }))

  return (
    <div className="space-y-1">
      <audio ref={audio} />
      <div className="flex items-center justify-center rounded-xl bg-surface-sunken p-2">
        <div className={compact ? 'w-[min(36%,19vh)]' : 'w-[min(60%,26vh)]'}>
          <Still plan={plan} image={image} large time={time} canvas={canvas} />
        </div>
      </div>
      <div className="flex items-center gap-3 text-xs tabular-nums text-secondary" dir="ltr">
        <IconButton
          icon={playing ? <Pause /> : <Play />}
          label={playing ? t('Pause') : t('Play')}
          onClick={toggle}
        />
        <Slider.Root
          className="flex-1"
          min={0}
          max={1000}
          value={Math.round(position * 1000)}
          onValueChange={(v) => seek(v / 1000)}
        >
          <Slider.Control className="flex h-11 w-full touch-none items-center">
            <Slider.Track className="h-1 w-full rounded-full bg-surface-hover">
              <Slider.Indicator className="rounded-full bg-action-primary" />
              <Slider.Thumb
                aria-label={t('Timeline')}
                getAriaValueText={() => time.toFixed(2) + ' s'}
                className="size-3 rounded-full bg-action-primary outline-offset-2 focus-visible:outline"
              />
            </Slider.Track>
          </Slider.Control>
        </Slider.Root>
        <output>
          {time.toFixed(1)} / {plan.segundos} s
        </output>
      </div>
      {!compact && (
        <div className="flex gap-1" dir="ltr">
          {scenes.map((key, i) => (
            <Button
              key={key}
              className="min-w-0"
              style={{ flex: cuts[i + 1] - cuts[i] }}
              variant="secondary"
              size="sm"
              aria-pressed={i === scene}
              onClick={() => seek(poster[i])}
            >
              <span className={i === scene ? 'truncate text-link' : 'truncate'} dir="auto">
                {plan[key]}
              </span>
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
