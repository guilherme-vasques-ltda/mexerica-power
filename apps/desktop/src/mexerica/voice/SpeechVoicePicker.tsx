import { useMutation, useQuery } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { stopReading } from './read-aloud'
import { SettingsSubRow } from './SettingsCard'
import { voiceLabel } from './speech-voices'
import { voiceKey } from './use-voice'
import { VoiceSampleButton } from './VoiceSample'

import type { VoiceProvider } from './contract'
import type { SpeechChoice, SpeechVoiceOffer } from './speech-voices'

type Offers = Partial<Record<VoiceProvider, SpeechVoiceOffer>>
const modelNames: Readonly<Record<string, string>> = {
  eleven_v4_turbo: 'Eleven v4 Turbo',
  eleven_v4: 'Eleven v4',
}

/**
 * The model and voice a provider reads with, saved for the person on the server, and a short
 * preview read with what is shown, billed to the person's key like any reading.
 */
export function SpeechVoicePicker({
  userId,
  provider,
  showSample = false,
}: {
  userId: string
  provider: VoiceProvider
  showSample?: boolean
}) {
  const queryKey = [...voiceKey(userId), 'speech-voices']
  const query = useQuery(
    { queryKey, queryFn: () => window.api.mexericaSpeechVoices() },
    queryClient,
  )
  const save = useMutation(
    {
      // Bound to the provider it was made for, so switching provider meanwhile never mixes them.
      mutationFn: (change: { provider: VoiceProvider; choice: SpeechChoice }) =>
        window.api.mexericaSaveSpeechVoice(change.provider, change.choice),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not save the voice'), err, { fallback: t('Something went wrong') }),
      onSuccess: (chosen, change) =>
        queryClient.setQueryData<Offers>(queryKey, (offers) => {
          const offer = offers?.[change.provider]

          return offer ? { ...offers, [change.provider]: { ...offer, chosen } } : offers
        }),
    },
    queryClient,
  )
  const offer = query.data?.[provider]

  if (query.isError)
    return (
      <div className="flex items-center gap-2 text-[12px] text-tertiary">
        {t('Could not load the voices')}
        <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!offer) return null
  const pending = save.isPending && save.variables.provider === provider
  const shown = (pending ? save.variables.choice : undefined) ?? offer.chosen
  const pick = (change: Partial<SpeechChoice>) => {
    stopReading()
    save.mutate({ provider, choice: { ...shown, ...change } })
  }
  const models = offer.models.map((model) => ({
    value: model,
    label: showSample ? (modelNames[model] ?? model) : model,
  }))
  const voicePicker = (
    <AppSelect
      className={showSample ? 'w-64' : 'flex-1'}
      value={shown.voice}
      options={offer.voices.map((voice) => ({
        value: voice,
        label: voiceLabel(voice, offer.labels),
      }))}
      onValueChange={(voice) => pick({ voice })}
      ariaLabel={t('Voice')}
      disabled={pending}
    />
  )
  const modelPicker = models.length > 1 && (
    <AppSelect
      className={showSample ? 'w-64' : undefined}
      value={shown.model ?? ''}
      options={models}
      onValueChange={(model) => pick({ model })}
      ariaLabel={t('Model')}
      disabled={pending}
    />
  )

  if (showSample) {
    const sample = t(
      "Hi, I'm Mexerica! I'm here to help you organize your day and bring your ideas to life.",
    )

    return (
      <div className="space-y-2">
        {models.length > 0 && (
          <SettingsSubRow label={t('Model')}>
            {modelPicker || <span className="text-[13px] text-primary">{models[0]?.label}</span>}
          </SettingsSubRow>
        )}
        <SettingsSubRow label={t('Voice')}>{voicePicker}</SettingsSubRow>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-muted p-3">
          <div className="min-w-0 max-w-prose">
            <p className="text-[13px] font-semibold text-primary">{t('Voice preview')}</p>
            <p className="mt-1 text-[13px] text-secondary">{sample}</p>
            <p className="mt-1 text-[12px] text-secondary">
              {t(
                'The preview is a short sentence in this voice, billed to your key and never stored.',
              )}
            </p>
          </div>
          <VoiceSampleButton provider={provider} choice={shown} sample={sample} />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {modelPicker}
      <div className="flex items-center gap-2">
        {voicePicker}
        <VoiceSampleButton provider={provider} choice={shown} />
      </div>
    </div>
  )
}
