import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { BOT_READ_PROVIDERS } from '../../../../shared/mexerica/voice/bot-voice-areas'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { controlsFor } from '../bot-voice-area-offer'
import { readAloudVoice, savedReadAloudVoice } from '../read-aloud-voice'
import { speechModelLabel, voiceLabel } from '../speech-voices'
import { useModelSelection } from '../use-model-selection'
import { voiceKey } from '../use-voice'
import { currentVoiceToTextAccount } from '../voice-to-text'

import { accountOption, advertisedRead, service } from './bot-voice-options'
import { useBotAreaPreview } from './BotAreaPreview'
import {
  ChoiceUnavailable,
  VoiceField,
  voiceFields,
  VoiceModelPanel,
  VoiceTuning,
} from './BotVoiceFields'
import { ReadReserveEditor } from './VoiceReserveEditor'

import type { ReadAloud } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { ChoiceProps } from './bot-voice-options'
import type { ReadReserveTarget } from './VoiceReserveEditor'

function useLocalVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])

  useEffect(() => {
    const synth = window.speechSynthesis

    if (!synth) return
    const update = () => setVoices(synth.getVoices().filter(({ localService }) => localService))

    update()
    synth.addEventListener('voiceschanged', update)

    return () => synth.removeEventListener('voiceschanged', update)
  }, [])

  return voices
}

export function BotReadChoices({
  userId,
  voice,
  offer,
  keys,
  busy,
  portrait,
  value,
  update,
  reserve,
}: ChoiceProps & {
  value: ReadAloud
  update: (value: ReadAloud) => void
  reserve?: ReadReserveTarget
}) {
  const usables = BOT_READ_PROVIDERS.filter(
    (provider) =>
      voice.tts.includes(provider) &&
      keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
  const catalogs = useQuery(
    {
      queryKey: [...voiceKey(userId), 'speech-voices'],
      queryFn: () => window.api.mexericaSpeechVoices(),
      enabled: usables.length > 0,
    },
    queryClient,
  )
  const voices = useLocalVoices()
  const { choice } = value
  const cloud = choice && choice.provider !== 'device' ? choice : undefined
  const catalog = cloud ? catalogs.data?.[cloud.provider] : undefined
  const playable =
    cloud &&
    usables.includes(cloud.provider) &&
    catalog?.voices.includes(cloud.voice) &&
    (catalog.models.length === 0
      ? cloud.model === null
      : cloud.model !== null && catalog.models.includes(cloud.model))
  const defaults = [accountOption(), { value: 'device', label: t('This computer’s voice (free)') }]
  const serviceOptions = usables.filter((provider) => catalogs.data?.[provider]).map(service)
  const selectService = (next: string) => {
    if (next === 'device' || next === '') {
      update({ ...value, choice: next === 'device' ? { provider: 'device' } : null })

      return
    }
    const provider = usables.find((provider) => provider === next)
    const nextCatalog = provider && catalogs.data?.[provider]

    if (provider && nextCatalog) update({ ...value, choice: { provider, ...nextCatalog.chosen } })
  }
  const unavailable = cloud && !serviceOptions.some(({ value }) => value === cloud.provider)
  const controls = cloud && controlsFor(offer.tuning.readAloud, cloud.provider, cloud.model)
  const accountPicked = savedReadAloudVoice(userId)
  const accountModel = useModelSelection(currentVoiceToTextAccount(userId), 'tts')
  const accountReader = readAloudVoice(accountPicked, voice, keys)
  const accountCloud = usables.find((provider) => provider === accountReader)
  const accountChoice = accountCloud && catalogs.data?.[accountCloud]?.chosen
  const preview: ReadAloud['choice'] = !choice
    ? accountModel || accountReader !== accountPicked
      ? null
      : accountReader === 'device'
        ? { provider: 'device' }
        : accountCloud && accountChoice
          ? { provider: accountCloud, ...accountChoice }
          : null
    : choice.provider === 'device'
      ? choice
      : playable
        ? advertisedRead(offer, choice)
        : null
  const sample = useBotAreaPreview(
    { kind: 'readAloud', choice: value.enabled ? preview : null },
    portrait,
  )
  const primaryVoice = cloud && catalog && (
    <VoiceField
      label={t('Voice')}
      value={cloud.voice}
      pick={(voice) => update({ ...value, choice: { ...cloud, voice } })}
      disabled={busy}
      options={catalog.voices.map((voice) => ({
        value: voice,
        label: voiceLabel(voice, catalog.labels),
      }))}
    />
  )
  const reserveOffer = voice.reserve?.readAloud
  const reserveEditor = reserve && reserveOffer && (
    <ReadReserveEditor
      key={cloud?.provider}
      primary={value.enabled && playable ? cloud.provider : undefined}
      offer={reserveOffer}
      tuning={offer}
      target={reserve}
      catalogs={Object.fromEntries(
        usables.map((provider) => [provider, catalogs.data?.[provider]]),
      )}
      busy={busy}
      primaryVoice={value.enabled ? primaryVoice : undefined}
    />
  )

  if (!value.enabled)
    return (
      <>
        <p className="text-[12px] text-secondary">{t('Replies will not be read aloud.')}</p>
        {reserveEditor}
      </>
    )

  return (
    <div className="space-y-4">
      {sample.card}
      <div className={voiceFields}>
        <VoiceField
          label={t('Service')}
          value={choice?.provider ?? ''}
          pick={selectService}
          disabled={busy}
          options={[
            ...defaults,
            ...serviceOptions,
            ...(unavailable ? [{ ...service(cloud.provider), disabled: true }] : []),
          ]}
        />
        {choice?.provider === 'device' && (
          <VoiceField
            label={t('Voice')}
            value={choice.voice ?? ''}
            options={[
              { value: '', label: t('Default') },
              ...voices.map(({ name }) => ({ value: name, label: name })),
            ]}
            pick={(voice) =>
              update({ ...value, choice: { provider: 'device', ...(voice && { voice }) } })
            }
            disabled={busy}
          />
        )}
        {cloud && catalog && (
          <>
            {catalog.models.length > 0 && (
              <VoiceField
                label={t('Model')}
                value={cloud.model ?? ''}
                pick={(model) =>
                  update({
                    ...value,
                    choice: { provider: cloud.provider, voice: cloud.voice, model },
                  })
                }
                disabled={busy}
                options={catalog.models.map((model) => ({
                  value: model,
                  label: speechModelLabel(model),
                }))}
              />
            )}
            {!reserveEditor && primaryVoice}
          </>
        )}
      </div>
      {reserveEditor}
      {cloud && !playable && !catalogs.isFetching && <ChoiceUnavailable />}
      {playable && cloud && controls && Object.keys(controls).length > 0 && (
        <VoiceModelPanel
          name={cloud.model ? speechModelLabel(cloud.model) : service(cloud.provider).label}
          preview={sample.button}
        >
          <VoiceTuning
            controls={controls}
            tuning={cloud.tuning ?? {}}
            update={(tuning) => update({ ...value, choice: { ...cloud, tuning } })}
            busy={busy}
          />
        </VoiceModelPanel>
      )}
    </div>
  )
}
