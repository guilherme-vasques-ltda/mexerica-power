import { AppSelect } from '../../../components/ui/select'
import { locale, t } from '../../../i18n'
import { voicePace, voiceTone } from '../bot-voice-areas'

import type { ModelControls } from '../bot-voice-area-offer'
import type { Pace, ReadTuning, Tone } from '../bot-voice-areas'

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
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[12px] font-medium text-secondary">{label}</span>
      <AppSelect
        className="w-full"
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
  const tone =
    controls.tone && 'values' in controls.tone
      ? controls.tone.values.flatMap((value) => {
          const known = voiceTone(value)

          return known ? [{ value, label: toneLabel(known) }] : []
        })
      : []
  const pace =
    controls.pace && 'values' in controls.pace
      ? controls.pace.values.flatMap((value) => {
          const known = voicePace(value)

          return known ? [{ value, label: paceLabel(known) }] : []
        })
      : []

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {tone.length > 0 && (
        <VoiceField
          label={t('Tone of voice')}
          value={tuning.tone ?? ''}
          disabled={busy}
          options={[{ value: '', label: t('Default') }, ...tone]}
          pick={(value) => update({ ...tuning, tone: voiceTone(value) })}
        />
      )}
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

        return (
          <label key={key} className="flex flex-col gap-2 text-[12px] text-secondary">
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
          </label>
        )
      })}
    </div>
  )
}

export function ChoiceUnavailable() {
  return (
    <p role="status" className="text-[12px] text-warning">
      {t('This model or voice is not offered')}
    </p>
  )
}
