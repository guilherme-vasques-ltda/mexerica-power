import { Slider } from '@base-ui/react/slider'
import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { sceneAt } from './media/cut'

import type { Cut } from './media/cut'
import type { Production } from './production'

export function CutPlayer({
  cut,
  plan,
  jump,
  onScene,
}: {
  cut: Cut
  plan: Production
  jump: { at: number }
  onScene: (n: number) => void
}) {
  const wide = plan.formato === '16:9'
  const canvas = useRef<HTMLCanvasElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const elapsed = useRef(0)
  const [time, display] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [seek, setSeek] = useState(jump)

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
        const position = Math.min(plan.segundos, at)
        const loading = cut.paint(screen, position, playing, plan)

        elapsed.current = position
        display(position)
        onScene(sceneAt(plan, position))
        if (position >= plan.segundos || (playing && cut.audio && player.ended)) {
          setPlaying(false)
          if (playing) setSeek({ at: plan.segundos })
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
  }, [cut, plan, playing, seek, onScene])

  function move(at: number) {
    setPlaying(false)
    setSeek({ at })
  }
  function toggle() {
    if (playing) move(elapsed.current)
    else {
      if (elapsed.current >= plan.segundos - 0.01) elapsed.current = 0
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
          className={
            wide
              ? 'aspect-video w-full rounded-lg'
              : plan.estilo === 'samba'
                ? 'aspect-[9/16] w-[min(97%,28vh)] rounded-lg'
                : 'aspect-[9/16] w-[min(68%,28vh)] rounded-lg'
          }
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
          min={0}
          max={plan.segundos * 100}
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
          {time.toFixed(2)} / {plan.segundos} s
        </output>
      </div>
    </div>
  )
}
