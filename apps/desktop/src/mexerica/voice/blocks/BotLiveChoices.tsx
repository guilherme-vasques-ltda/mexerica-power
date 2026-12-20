import { useQueries } from '@tanstack/react-query'

import { BOT_VOICE_SILENCES } from '../../../../shared/mexerica/voice/bot-voice-areas'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { controlsFor } from '../bot-voice-area-offer'
import {
  liveCallKeyRevision,
  liveCallOptionsKey,
  pickedChoice,
  savedLiveCallPicks,
} from '../realtime-contract'
import { voiceLabel } from '../speech-voices'
import { voiceKey } from '../use-voice'

import { accountOption, advertisedLive, service } from './bot-voice-options'
import { useBotAreaPreview } from './BotAreaPreview'
import {
  ChoiceUnavailable,
  VoiceField,
  voiceFields,
  VoiceModelPanel,
  VoiceTone,
  VoiceTuning,
} from './BotVoiceFields'

import type { Live } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { ChoiceProps } from './bot-voice-options'

const labelled = (value: string) => ({ value, label: voiceLabel(value) })

export function BotLiveChoices({
  userId,
  voice,
  offer,
  keys,
  busy,
  portrait,
  value,
  update,
}: ChoiceProps & {
  value: Live
  update: (value: Live) => void
}) {
  const providers = (['openai', 'google'] as const).filter(
    (provider) =>
      voice.relay?.providers.includes(provider) &&
      keys?.some((key) => key.provider === provider && key.status === 'ok'),
  )
  const queries = useQueries(
    {
      queries: providers.map((provider) => ({
        queryKey: liveCallOptionsKey(
          voiceKey(userId),
          provider,
          liveCallKeyRevision(keys, provider),
        ),
        queryFn: () => window.api.mexericaLiveCallOptions(provider),
        staleTime: 24 * 60 * 60 * 1000,
      })),
    },
    queryClient,
  )
  const catalogs = new Map(providers.map((provider, index) => [provider, queries[index]?.data]))
  const { choice, silenceSeconds } = value
  const catalog = choice && catalogs.get(choice.provider)
  const playable =
    choice &&
    catalog &&
    catalog.models.includes(choice.model) &&
    catalog.voices.includes(choice.voice)
  const controls = choice && controlsFor(offer.tuning.live, choice.provider, choice.model)
  const picks = savedLiveCallPicks(userId)
  const accountProvider =
    providers.find((provider) => provider === picks.provider) ?? providers.at(0)
  const accountCatalog = accountProvider && catalogs.get(accountProvider)
  const accountChoice = pickedChoice(
    accountCatalog || undefined,
    picks.provider === accountProvider ? picks : {},
  )
  const preview: Live['choice'] = !choice
    ? accountProvider && accountCatalog && accountChoice.model && accountChoice.voice
      ? { provider: accountProvider, model: accountChoice.model, voice: accountChoice.voice }
      : null
    : playable
      ? advertisedLive(offer, choice)
      : null
  const chooseProvider = (next: string) => {
    const provider = providers.find((provider) => provider === next)
    const catalog = provider && catalogs.get(provider)

    if (!next) update({ ...value, choice: null })
    else if (provider && catalog)
      update({
        ...value,
        choice: { provider, model: catalog.defaultModel, voice: catalog.defaultVoice },
      })
  }
  const silence = BOT_VOICE_SILENCES.filter((seconds) =>
    voice.relay?.silenceChoices.includes(seconds),
  )
  const sample = useBotAreaPreview({ kind: 'live', choice: preview }, portrait)
  const silenceField = silence.length > 0 && (
    <VoiceField
      label={t('End the call after silence')}
      value={silenceSeconds ? String(silenceSeconds) : ''}
      pick={(next) =>
        update({ ...value, silenceSeconds: silence.find((seconds) => String(seconds) === next) })
      }
      options={[
        { value: '', label: t('Default') },
        ...silence.map((seconds) => ({
          value: String(seconds),
          label:
            seconds === 120
              ? t('{count} minutes', { count: 2 })
              : t('{count} seconds', { count: seconds }),
        })),
      ]}
      disabled={busy}
    />
  )

  return (
    <div className="space-y-4">
      {sample.card}
      <div className={voiceFields}>
        <VoiceField
          label={t('Service')}
          value={choice?.provider ?? ''}
          pick={chooseProvider}
          disabled={busy}
          options={[
            accountOption(),
            ...providers.filter((provider) => catalogs.get(provider)).map(service),
            ...(choice && !catalog ? [{ ...service(choice.provider), disabled: true }] : []),
          ]}
        />
        {choice && catalog && (
          <>
            <VoiceField
              label={t('Model')}
              value={choice.model}
              pick={(model) =>
                update({
                  ...value,
                  choice: { provider: choice.provider, voice: choice.voice, model },
                })
              }
              options={catalog.models.map((model) => ({ value: model, label: model }))}
              disabled={busy}
            />
            <VoiceField
              label={t('Voice')}
              value={choice.voice}
              pick={(voice) => update({ ...value, choice: { ...choice, voice } })}
              options={catalog.voices.map(labelled)}
              disabled={busy}
            />
            <VoiceTone
              control={controls?.tone}
              tone={choice.tone}
              pick={(tone) => update({ ...value, choice: { ...choice, tone } })}
              busy={busy}
              live
            />
          </>
        )}
      </div>
      {choice && !playable && !queries.some(({ isFetching }) => isFetching) && (
        <ChoiceUnavailable />
      )}
      {preview ? (
        <VoiceModelPanel name={preview.model} preview={sample.button}>
          {playable && choice && controls?.pace && (
            <VoiceTuning
              controls={{ pace: controls.pace }}
              tuning={choice}
              update={({ pace }) => update({ ...value, choice: { ...choice, pace } })}
              busy={busy}
            />
          )}
          {silenceField}
        </VoiceModelPanel>
      ) : (
        <div className={voiceFields}>{silenceField}</div>
      )}
      {silence.length > 0 && (
        <p className="text-[12px] text-secondary">
          {t('The call ends if no one speaks during this time.')}
        </p>
      )}
      <p className="text-[12px] text-secondary">
        {t(
          "In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results.",
        )}
      </p>
    </div>
  )
}
