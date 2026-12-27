import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { poses } from './shotBoard'
import type { Shot } from './productionTypes'
import type { ShotBoard } from './shotBoard'

type Props = {
  shot: Shot
  samba: boolean
  change: (board: ShotBoard) => void
  seek: (time: number) => void
}

export function BoardControls({ shot, samba, change, seek }: Props) {
  const board = shot.ficha ?? {}
  const [first, contact, last] = poses(shot)
  const mask = board.mascara
  const focus = board.foco

  function field(label: string, value: number, min: number, max: number, set: (n: number) => void) {
    return (
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        {label}
        <input
          type="number"
          className={`${fieldClass} h-8`}
          min={min}
          max={max}
          step={1}
          defaultValue={value}
          onBlur={(e) => {
            e.currentTarget.value = String(value)
          }}
          onChange={(ev) => {
            const n = ev.target.valueAsNumber

            if (Number.isInteger(n) && n >= min && n <= max) set(n)
          }}
        />
      </label>
    )
  }

  return (
    <details className="space-y-2 text-xs" data-motion-board="">
      <summary className="cursor-pointer font-medium">{t('Shot board')}</summary>
      {[board.entrada, board.contato, board.saida, board.motivo].map(
        (line, i) =>
          line && (
            <p key={i} dir="auto" className="break-words text-secondary">
              {line}
            </p>
          ),
      )}
      <div className="flex flex-wrap items-end gap-2">
        {field(t('Key frame'), contact, first, last, (n) => {
          change({ ...board, quadroContato: n - first })
          seek(n / 30)
        })}
        {(['fixa', 'movel'] as const).map((mode) => (
          <Button
            key={mode}
            size="xs"
            variant={mode === board.camera ? 'secondary' : 'ghost'}
            aria-pressed={mode === board.camera}
            onClick={() => change({ ...board, camera: mode })}
          >
            {mode === 'fixa' ? t('Fixed camera') : t('Moving camera')}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          variant={focus ? 'secondary' : 'ghost'}
          aria-pressed={!!focus}
          onClick={() => {
            change({ ...board, foco: focus ? undefined : [0.5, 0.5, 0.2] })
            seek(last / 30)
          }}
        >
          {t('Focus')}
        </Button>
        {!samba && shot.texto && last > first && (
          <Button
            size="xs"
            variant={mask ? 'secondary' : 'ghost'}
            aria-pressed={!!mask}
            onClick={() => {
              change({
                ...board,
                mascara: mask
                  ? undefined
                  : { inicio: 0, fim: Math.min(9, last - first), lado: 'esquerda' },
              })
              seek((first + Math.min(4, last - first)) / 30)
            }}
          >
            {t('Reveal text')}
          </Button>
        )}
      </div>
      {focus && (
        <div dir="ltr" className="grid grid-cols-3 gap-2">
          {['X %', 'Y %', t('Size') + ' %'].map((label, i) => (
            <div key={i}>
              {field(label, Math.round(focus[i] * 100), i === 2 ? 1 : 0, 100, (n) => {
                const next = structuredClone(focus)

                next[i] = n / 100
                change({ ...board, foco: next })
                seek(last / 30)
              })}
            </div>
          ))}
        </div>
      )}
      {mask && (
        <div className="grid grid-cols-3 items-end gap-2">
          {field(t('Start|clip'), mask.inicio + first, first, first + mask.fim - 1, (n) => {
            change({ ...board, mascara: { ...mask, inicio: n - first } })
            seek(n / 30)
          })}
          {field(t('End|clip'), mask.fim + first, first + mask.inicio + 1, last, (n) => {
            change({ ...board, mascara: { ...mask, fim: n - first } })
            seek(n / 30)
          })}
          <Button
            variant="secondary"
            size="xs"
            aria-label={t('Direction')}
            onClick={() => {
              change({
                ...board,
                mascara: { ...mask, lado: mask.lado === 'esquerda' ? 'direita' : 'esquerda' },
              })
              seek((first + Math.ceil((mask.inicio + mask.fim) / 2)) / 30)
            }}
          >
            {mask.lado === 'esquerda' ? '→' : '←'}
          </Button>
        </div>
      )}
    </details>
  )
}
