import { Slider } from '@base-ui/react/slider'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { BoardControls } from './BoardControls'
import type { ShotBoard } from './shotBoard'
import { alignVoice } from './alignment'
import { sharedWord } from './art/continuity'
import { frameAt, reading, timingRange } from './phrasing'
import type { Direction } from './phrasing'

import type { Cut } from './media/cut'
import type { Production, Shot } from './productionTypes'

type Props = {
  plan: Production
  shot: Shot
  next?: Shot
  cut?: Cut
  board: (value: ShotBoard) => void
  change: (value: Direction) => void
  seek: (at: number) => void
}
function VoiceFile({ shot, plan, change, seek }: Props) {
  const ref = useRef<HTMLInputElement>(null)
  const voices = plan.faixas.filter(
    (c) =>
      !c.reverso &&
      c.inicio < shot.fim &&
      c.inicio + c.duracao > shot.inicio &&
      plan.ativos.some((a) => a.id === c.id && a.tipo === 'voz'),
  )

  if (voices.length !== 1) return null
  async function align(file: File) {
    try {
      if (file.size > 1024 * 1024) throw new Error('Invalid timing file')
      const ritmo = alignVoice(JSON.parse(await file.text()), shot, voices[0])

      if (!ref.current) return
      change({ ponte: shot.ponte, ritmo })
      seek(frameAt(shot.inicio + ritmo[0]) / 30)
    } catch (err) {
      if (ref.current)
        toast.apiError(t('No matches'), err, { fallback: t('Check the words and voice times.') })
    }
  }

  return (
    <>
      <input
        hidden
        ref={ref}
        type="file"
        accept=".json"
        onChange={(e) => {
          const file = e.target.files?.[0]

          e.target.value = ''
          if (file) void align(file)
        }}
      />
      <Button size="xs" variant="secondary" onClick={() => ref.current?.click()}>
        {t('Voice timing')} · JSON
      </Button>
    </>
  )
}

export function Timing(props: Props) {
  const { shot, next, plan, cut, change, seek } = props
  const [open, expand] = useState(false)
  const [selected, select] = useState(0)
  const [word, pick] = useState<number>()
  const lines = reading(shot, plan.estilo === 'samba')
  const group = lines[selected] ?? lines[0]
  const all = lines.flatMap((g) => g.times)
  const w = group && word !== undefined && word < group.words.length ? word : undefined
  const index = group ? group.index + (w ?? 0) : 0
  const size = w === undefined && group ? group.words.length : 1
  const start = frameAt(shot.inicio)
  const end = frameAt(shot.fim) - 1
  const { frame, min, max, value, shift } = timingRange(shot, all.length ? all : [0], index, size)
  const tight = lines.flatMap((g) => (g.warning ? [g.warning] : []))
  const shared = next && sharedWord(shot.texto, next.texto)
  const markers = (cut?.accents ?? []).filter((a) => a.at >= shot.inicio && a.at < shot.fim)
  const wave = cut?.wave.subarray(Math.round(shot.inicio * 100), Math.round(shot.fim * 100))

  function move(f: number) {
    const at = Math.min(max, Math.max(min, f))

    change({ ritmo: shift(at), ponte: shot.ponte })
    seek(at / 30)
  }

  return (
    <div className="space-y-2 text-xs" data-motion-timing="">
      <BoardControls shot={shot} seek={seek} samba={plan.estilo === 'samba'} change={props.board} />
      {(next || group) && (
        <Button size="xs" variant="secondary" aria-expanded={open} onClick={() => expand(!open)}>
          {t('Timing and transitions')}
        </Button>
      )}
      {tight.map((g, i) => (
        <p key={i} role="status" className="break-words text-warning">
          {t('Allow more time to read')} · <bdi>{g.text}</bdi> · {(g.frames / 30).toFixed(2)} s
        </p>
      ))}
      {open && (
        <>
          {group && (
            <>
              <div className="flex flex-wrap gap-1">
                {lines.map((g, i) => (
                  <Button
                    key={g.index}
                    variant={g === group && w === undefined ? 'secondary' : 'ghost'}
                    size="xs"
                    aria-pressed={group === g && w === undefined}
                    className="max-w-full"
                    onClick={() => {
                      select(i)
                      pick(undefined)
                      seek(frameAt(shot.inicio + g.at) / 30)
                    }}
                  >
                    <bdi className="truncate">{g.text}</bdi>
                  </Button>
                ))}
              </div>
              <p className="flex flex-wrap gap-x-3 text-secondary tabular-nums">
                <span>
                  {t('From first word')} · {(group.frames / 30).toFixed(2)} s
                </span>
                <span>
                  {t('Full phrase')} · {(group.fullFrames / 30).toFixed(2)} s
                </span>
              </p>
              {group.words.length > 1 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span>{t('Words')}</span>
                  {group.words.map((text, i) => (
                    <Button
                      size="xs"
                      variant={w === i ? 'secondary' : 'ghost'}
                      key={i}
                      aria-pressed={w === i}
                      className="max-w-full"
                      onClick={() => {
                        pick(i)
                        seek(frame(group.index + i) / 30)
                      }}
                    >
                      <bdi className="truncate">{text}</bdi>
                    </Button>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2 tabular-nums" dir="ltr">
                <Slider.Root
                  className="flex-1"
                  min={start}
                  max={end}
                  step={1}
                  value={value}
                  onValueChange={move}
                  disabled={min >= max}
                >
                  <Slider.Control className="relative flex h-10 w-full touch-none items-center">
                    <svg
                      className="absolute inset-0 h-full w-full text-tertiary"
                      preserveAspectRatio="none"
                      viewBox="0 0 100 40"
                      aria-hidden="true"
                    >
                      {wave &&
                        Array.from({ length: 100 }, (_, i) => {
                          const level = 16 * (wave[Math.floor((i * wave.length) / 100)] ?? 0)

                          return (
                            <line
                              key={i}
                              x1={i}
                              x2={i}
                              y1={20 - level}
                              y2={20 + level}
                              stroke="currentColor"
                              opacity=".42"
                              strokeWidth=".65"
                            />
                          )
                        })}
                      {markers.map((a, i) => {
                        const x = (100 * (a.at - shot.inicio)) / (shot.fim - shot.inicio)

                        return (
                          <line
                            key={i}
                            x1={x}
                            x2={x}
                            y1={a.kind === 'musica' ? 0 : 29}
                            y2={a.kind === 'musica' ? 11 : 40}
                            stroke="currentColor"
                            strokeWidth=".7"
                          />
                        )
                      })}
                    </svg>
                    <Slider.Track className="relative h-1 w-full rounded-full bg-surface-hover">
                      <Slider.Indicator className="rounded-full bg-action-primary" />
                      <Slider.Thumb
                        aria-label={t('Word timing')}
                        getAriaValueText={() => (value / 30).toFixed(2) + ' s'}
                        className="size-3 rounded-full bg-action-primary outline-offset-2 focus-visible:outline"
                      />
                    </Slider.Track>
                  </Slider.Control>
                </Slider.Root>
                <output>{(value / 30).toFixed(2)} s</output>
              </div>
              {(['musica', 'efeito'] as const).map((kind) => {
                const hits = markers
                  .filter(
                    (a) =>
                      a.kind === kind &&
                      Math.round(a.at * 30) >= min &&
                      Math.round(a.at * 30) <= max,
                  )
                  .sort(
                    (a, b) =>
                      Math.abs(a.at - value / 30) - Math.abs(b.at - value / 30) ||
                      b.strength - a.strength,
                  )
                  .slice(0, 3)
                  .sort((a, b) => a.at - b.at)

                if (!hits.length) return null

                return (
                  <div className="flex flex-wrap items-center gap-1" key={kind}>
                    {kind === 'musica' ? t('Music') : t('Sound effects')}
                    {hits.map((a, i) => (
                      <Button
                        size="xs"
                        variant="secondary"
                        key={i}
                        onClick={() => move(Math.round(a.at * 30))}
                      >
                        {a.at.toFixed(3)} s
                      </Button>
                    ))}
                  </div>
                )
              })}
              <div className="flex flex-wrap gap-1">
                <VoiceFile {...props} key={shot.texto} />
                {shot.ritmo && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => change({ ponte: shot.ponte, ritmo: undefined })}
                  >
                    {t('Reset')} · {t('Words')}
                  </Button>
                )}
              </div>
            </>
          )}
          {next && (
            <div className="flex flex-wrap items-center gap-1">
              {t('Transition')}
              {([undefined, 'forma', 'palavra'] as const).map((mode) =>
                mode === 'palavra' && !shared ? null : (
                  <Button
                    size="xs"
                    key={mode ?? 'none'}
                    aria-pressed={mode === shot.ponte}
                    className="max-w-full"
                    variant={mode === shot.ponte ? 'secondary' : 'ghost'}
                    onClick={() => {
                      change({ ritmo: shot.ritmo, ponte: mode })
                      seek(Math.max(shot.inicio, (frameAt(shot.fim) - 1) / 30))
                    }}
                  >
                    <bdi className="truncate">
                      {!mode ? t('None') : mode === 'forma' ? t('Shape') : shared}
                    </bdi>
                  </Button>
                ),
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
