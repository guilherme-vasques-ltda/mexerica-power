import { Slider } from '@base-ui/react/slider'
import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { sceneAt } from './media/cut'

import type { Cut } from './media/cut'
import type { Production } from './production'

export function CutPlayer({
  cut,
  plan,
  jump,
  onScene,
  range,
}: {
  cut: Cut
  plan: Production
  jump: { at: number }
  onScene?: (n: number) => void
  range?: { start: number; end: number }
}) {
  const wide = plan.formato === '16:9'
  const portrait =
    plan.estilo === 'samba'
      ? 'aspect-[9/16] w-[min(97%,28vh)] rounded-lg'
      : 'aspect-[9/16] w-[min(68%,28vh)] rounded-lg'
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const elapsed = useRef(jump.at)
  const firstPlay = useRef(Boolean(range))
  const min = range?.start ?? 0
  const max = range?.end ?? plan.segundos
  const [time, display] = useState(jump.at)
  const [playing, setPlaying] = useState(false)
  const [seek, setSeek] = useState(jump)

  // Swap only the drawing while playing. Keep the audio clock and the
  // underlying video running, even across a live A/B switch.
  const livePlan = useStableCallback(() => plan)
  const still = playing ? undefined : plan

  useEffect(() => {
    const screen = canvas.current
    const player = audio.current

    if (!screen || !player) return
    let frame = 0
    let live = true
    const start = performance.now()
    const from = playing ? elapsed.current : seek.at

    if (cut.audio) player.currentTime = from
    function fail(err: unknown) {
      if (!live) return
      setPlaying(false)
      toast.apiError(t('Could not load the media'), err, { fallback: t('Choose another file') })
    }
    if (playing && cut.audio) void player.play().catch(fail)
    const draw = () => {
      try {
        let at = from

        if (playing) at = cut.audio ? player.currentTime : from + (performance.now() - start) / 1000
        const position = Math.max(min, Math.min(max, at))
        const edit = still ?? livePlan()
        const loading = cut.paint(screen, position, playing, edit)

        elapsed.current = position
        display(position)
        onScene?.(sceneAt(edit, position))
        if (playing && (position >= max || (cut.audio && player.ended))) {
          setPlaying(false)
          setSeek({ at: max })
        } else if (playing || loading) frame = requestAnimationFrame(draw)
      } catch (err) {
        fail(err)
      }
    }

    draw()

    return () => {
      live = false
      cancelAnimationFrame(frame)
      player.pause()
      cut.pause()
    }
  }, [cut, livePlan, still, playing, seek, onScene, min, max])

  function move(at: number) {
    firstPlay.current = false
    setPlaying(false)
    setSeek({ at: Math.min(max, Math.max(min, at)) })
  }
  function toggle() {
    if (playing) move(elapsed.current)
    else {
      if (firstPlay.current || elapsed.current >= max - 0.01) elapsed.current = min
      firstPlay.current = false
      setPlaying(true)
    }
  }

  return (
    <div className="space-y-1">
      <audio ref={audio} src={cut.audio ?? undefined} />
      {!cut.audio && <p className="text-xs text-secondary">{t('No audio')}</p>}
      {Array.from(cut.shortVoices, ([id, end]) => (
        <p key={id} role="status" className="break-words text-xs text-secondary">
          {id} ·{' '}
          {t('The voice ends at {time} s. The rest of this segment is silent.', {
            time: Number(end.toFixed(2)),
          })}
        </p>
      ))}
      <div className="flex justify-center rounded-xl bg-surface-sunken p-2">
        <canvas
          ref={canvas}
          data-motion-film=""
          aria-label={plan.objetivo}
          width={wide ? 960 : 540}
          height={wide ? 540 : 960}
          className={wide ? 'aspect-video w-full rounded-lg' : portrait}
        />
      </div>
      <div className="flex items-center gap-2 text-xs tabular-nums text-secondary" dir="ltr">
        <IconButton
          icon={playing ? <Pause /> : <Play />}
          label={playing ? t('Pause') : t('Play')}
          onClick={toggle}
        />
        <Slider.Root
          className="flex-1"
          min={Math.round(min * 100)}
          max={Math.round(max * 100)}
          value={Math.round(time * 100)}
          onValueChange={(n) => move(n / 100)}
        >
          <Slider.Control className="flex h-10 w-full touch-none items-center">
            <Slider.Track className="h-1 w-full rounded-full bg-surface-hover">
              <Slider.Indicator className="rounded-full bg-action-primary" />
              <Slider.Thumb
                aria-label={t('Timeline')}
                getAriaValueText={() => `${time.toFixed(2)} s`}
                className="size-3 rounded-full bg-action-primary outline-offset-2 focus-visible:outline"
              />
            </Slider.Track>
          </Slider.Control>
        </Slider.Root>
        <output>
          {time.toFixed(2)} / {range ? max.toFixed(2) : max} s
        </output>
      </div>
    </div>
  )
}
