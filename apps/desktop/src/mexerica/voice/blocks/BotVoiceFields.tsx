import { voicePace, voiceTone } from '../../../../shared/mexerica/voice/bot-voice-areas'
import { AppSelect } from '../../../components/ui/select'
import { locale, t } from '../../../i18n'

import type { Pace, ReadTuning, Tone } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { ModelControls } from '../bot-voice-area-offer'
import type { ReactNode } from 'react'

export const voiceFields = 'grid gap-x-[18px] gap-y-3 @[420px]:grid-cols-2'

type Option = { value: string; label: string; disabled?: boolean }

export function VoiceField({
  label,
  value,
  options,
  pick,
  disabled,
}: {
  label: string
  value: string
  options: Option[]
  pick: (value: string) => void
  disabled?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-primary">{label}</span>
      <AppSelect
        className="min-h-9 w-full"
        ariaLabel={label}
        value={value}
        options={options}
        onValueChange={pick}
        disabled={disabled}
      />
    </div>
  )
}

const toneLabel = (tone: Tone) =>
  ({
    natural: t('Natural'),
    calm: t('Calm|voiceTone'),
    animated: t('Animated|voiceTone'),
    formal: t('Formal'),
  })[tone]
const paceLabel = (pace: Pace) =>
  ({
    slow: t('Slow'),
    normal: t('Normal'),
    fast: t('Fast'),
  })[pace]

export function VoiceTone({
  control,
  tone,
  pick,
  busy,
  live = false,
}: {
  control: ModelControls['controls']['tone']
  tone?: Tone
  pick: (value: Tone | undefined) => void
  busy: boolean
  live?: boolean
}) {
  if (!control || !('values' in control)) return null
  const options = control.values.flatMap((value) => {
    const known = voiceTone(value)

    return known ? [{ value, label: toneLabel(known) }] : []
  })

  if (!options.length) return null

  return (
    <VoiceField
      label={live ? t('Conversation tone') : t('Tone of voice')}
      value={tone ?? ''}
      disabled={busy}
      options={[{ value: '', label: t('Default') }, ...options]}
      pick={(value) => pick(voiceTone(value))}
    />
  )
}

export function VoiceTuning({
  controls,
  tuning,
  update,
  busy,
}: {
  controls: ModelControls['controls']
  tuning: ReadTuning
  update: (value: ReadTuning) => void
  busy: boolean
}) {
  const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const captions = {
    speed: t('Speed'),
    stability: t('Stability'),
    similarity: t('Similarity to the original voice'),
    styleExaggeration: t('Style intensity'),
  }
  const pace =
    controls.pace && 'values' in controls.pace
      ? controls.pace.values.flatMap((value) => {
          const known = voicePace(value)

          return known ? [{ value, label: paceLabel(known) }] : []
        })
      : []

  return (
    <>
      {pace.length > 0 && (
        <VoiceField
          label={t('Speaking pace')}
          value={tuning.pace ?? ''}
          disabled={busy}
          options={[{ value: '', label: t('Default') }, ...pace]}
          pick={(value) => update({ ...tuning, pace: voicePace(value) })}
        />
      )}
      {(['speed', 'stability', 'similarity', 'styleExaggeration'] as const).map((key) => {
        const control = controls[key]

        if (!control || !('min' in control)) return null
        const { min, max, step } = control
        const value = tuning[key] ?? Math.min(max, Math.max(min, key === 'speed' ? 1 : 0.5))
        const shown =
          tuning[key] === undefined
            ? t('Default')
            : key === 'speed'
              ? `${numberFormat.format(value)}×`
              : `${numberFormat.format(value * 100)}%`

        return [
          <label
            key={key}
            className="flex flex-col justify-center gap-2 text-[13px] font-semibold text-primary"
          >
            <span className="flex justify-between gap-2">
              {captions[key]} <output>{shown}</output>
            </span>
            <input
              type="range"
              aria-label={captions[key]}
              aria-valuetext={shown}
              className="w-full accent-action-primary focus-visible:outline-line-focus"
              min={min}
              max={max}
              step={step}
              value={value}
              disabled={busy}
              onChange={(event) => update({ ...tuning, [key]: Number(event.target.value) })}
            />
          </label>,
          key === 'speed' && (
            <VoiceTone
              key="tone"
              control={controls.tone}
              tone={tuning.tone}
              pick={(tone) => update({ ...tuning, tone })}
              busy={busy}
            />
          ),
        ]
      })}
      {(!controls.speed || !('min' in controls.speed)) && (
        <VoiceTone
          control={controls.tone}
          tone={tuning.tone}
          pick={(tone) => update({ ...tuning, tone })}
          busy={busy}
        />
      )}
      {controls.stability && controls.similarity && (
        <p className="col-span-full text-[12px] text-secondary">
          {t(
            'More stability makes speech steadier. More similarity keeps it closer to the original voice.',
          )}
        </p>
      )}
      {controls.speed && (
        <p className="col-span-full text-[12px] text-secondary">
          {t('Start at normal speed. Increase it a little to hear long replies faster.')}
        </p>
      )}
      {controls.tone && controls.pace && (
        <p className="col-span-full text-[12px] text-secondary">
          {t('Tone and pace guide how the Bot speaks. The result can vary with each reply.')}
        </p>
      )}
    </>
  )
}

export function VoiceModelPanel({
  name,
  preview,
  children,
}: {
  name: string
  preview: ReactNode
  children: ReactNode
}) {
  return (
    <section className="space-y-3 border-t border-line-control pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-primary">{name}</h3>
        {preview}
      </div>
      <div className={voiceFields}>{children}</div>
    </section>
  )
}

export function ChoiceUnavailable() {
  return (
    <p role="status" className="text-[12px] text-warning">
      {t('This model or voice is not offered')}
    </p>
  )
}
