import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { mediaFeedback } from './mediaFeedback'
import { poses } from './shotBoard'

import type { Cut } from './media/cut'
import type { Production } from './production'

// The player is unmounted on the Plan tab. Decode serially on its existing
// media handles, keeping all frames and the inspection overlays local.
export function ShotStrip({ cut, plan, scene }: { cut: Cut; plan: Production; scene: number }) {
  const [gray, setGray] = useState(false)
  const [clean, setClean] = useState(false)
  const [overlap, setOverlap] = useState(false)
  const [attempt, retry] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const strip = useRef<HTMLDivElement>(null)
  const shot = plan.cenas[scene]
  const next = plan.cenas[scene + 1]
  const samples = poses(shot)
  const board = shot.ficha
  const overlay = scene + 1 < plan.cenas.length && overlap
  const wide = plan.formato === '16:9'
  const canHide = !plan.estilo || plan.estilo === 'samba'

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const targets = strip.current!.querySelectorAll('canvas')
    const reference =
      clean && canHide
        ? {
            ...plan,
            cenas: plan.cenas.map((s) => ({ ...s, texto: '', objetivo: '', ponte: undefined })),
          }
        : plan

    async function render() {
      const frames = poses(plan.cenas[scene])
      const following = plan.cenas[scene + 1]
      const source = document.createElement('canvas')

      source.width = wide ? 640 : 360
      source.height = wide ? 360 : 640
      setStatus('loading')
      for (const [i, f] of frames.entries()) {
        signal.throwIfAborted()
        await cut.drawFrame(source, f / 30, reference, signal)
        signal.throwIfAborted()
        const canvas = targets[i]
        const ctx = canvas.getContext('2d')

        if (!ctx) throw new Error('Missing canvas')
        ctx.globalAlpha = 1
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(source, 0, 0)
        if (i === 2 && following && overlay) {
          await cut.drawFrame(source, poses(following)[0] / 30, reference, signal)
          signal.throwIfAborted()
          ctx.globalAlpha = 0.5
          ctx.drawImage(source, 0, 0)
          ctx.globalAlpha = 1
        }
      }
      setStatus('ready')
    }
    void render().catch((error: unknown) => {
      if (signal.aborted) return
      setStatus('error')
      mediaFeedback(error, plan)
    })

    return () => controller.abort()
  }, [attempt, canHide, clean, cut, overlay, plan, scene, wide])

  const labels = [t('Start|clip'), t('Key frame'), t('End|clip')]
  const captions = [board?.entrada, board?.contato, board?.saida]
  const focus = board?.foco

  return (
    <div className="space-y-2" data-motion-strip="">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="xs"
          variant={gray ? 'secondary' : 'ghost'}
          aria-pressed={gray}
          onClick={() => setGray(!gray)}
        >
          {t('Grayscale')}
        </Button>
        {canHide && (
          <Button
            size="xs"
            variant={clean ? 'secondary' : 'ghost'}
            aria-pressed={clean}
            onClick={() => setClean(!clean)}
          >
            {t('Hide titles')}
          </Button>
        )}
        {next && (
          <Button
            size="xs"
            variant={overlay ? 'secondary' : 'ghost'}
            aria-pressed={overlay}
            onClick={() => setOverlap(!overlay)}
          >
            {t('Overlay frames')} · 50%
          </Button>
        )}
      </div>
      {status === 'loading' && (
        <p role="status" className="text-secondary">
          {t('Loading…')}
        </p>
      )}
      {status === 'error' && (
        <Button variant="secondary" size="xs" onClick={() => retry(attempt + 1)}>
          {t('Retry')}
        </Button>
      )}
      <div ref={strip} className="grid grid-cols-3 gap-2 text-xs" aria-busy={status === 'loading'}>
        {samples.map((f, i) => (
          <figure key={i} className="min-w-0 space-y-1 break-words">
            <div className="relative mx-auto max-w-[120px] overflow-hidden rounded-md bg-surface-sunken">
              <canvas
                width={wide ? 640 : 360}
                height={wide ? 360 : 640}
                aria-label={labels[i]}
                className={`block w-full ${gray ? 'grayscale' : ''} ${status === 'ready' ? '' : 'invisible'}`}
              />
              {i === 2 && focus && status === 'ready' && (
                <span
                  aria-hidden="true"
                  className="absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-action-primary"
                  style={{
                    left: `${focus[0] * 100}%`,
                    top: `${focus[1] * 100}%`,
                    width: `${focus[2] * 100}%`,
                  }}
                />
              )}
            </div>
            <figcaption>
              <span className="font-medium">
                {labels[i]} ·{' '}
                <bdi>
                  {f}
                  {overlay && i === 2 && next ? ` + ${poses(next)[0]}` : ''}
                </bdi>
              </span>
              {captions[i] && (
                <p dir="auto" className="mt-1 text-secondary">
                  {captions[i]}
                </p>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
      {board?.motivo && (
        <p dir="auto" className="break-words">
          {board.motivo}
        </p>
      )}
      {board?.camera && (
        <p className="text-xs text-secondary">
          {board.camera === 'fixa' ? t('Fixed camera') : t('Moving camera')}
        </p>
      )}
    </div>
  )
}
