import { useQuery } from '@tanstack/react-query'
import { useState, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { requestSettingsSection } from '../settings-link/openSettings'

import { deviceVoiceStore } from './blocks/voice-blocks'
import { botCallProviders, offeredBotLive } from './bot-voice'
import { BotLiveRows } from './BotLiveRows'
import { BotVoiceBadge } from './BotVoiceBadge'
import { VOICE_PROVIDER_INFO } from './providers'
import { SettingsCard, SettingsRow, SettingsSubRow } from './SettingsCard'
import { VOICE_SETTINGS_SECTION } from './settings-nav'
import { voiceLabel } from './speech-voices'
import { useBotVoice, useSaveBotVoice } from './use-bot-voice'
import { useVoiceCapabilities, useVoiceKeys, voiceKey } from './use-voice'
import { ProviderVoiceNotice, VoiceSampleButton } from './VoiceSample'

import type { BotReadAloud, BotVoice } from './bot-voice'
import type { VoiceCapabilities, VoiceProvider } from './contract'

const DEFAULT_VOICE = ''

/** Voices this computer speaks with on its own, by name: the ones a Bot may read with. */
function useDeviceVoiceNames(): string[] {
  const [store] = useState(() =>
    deviceVoiceStore(typeof window === 'undefined' ? undefined : window.speechSynthesis),
  )

  useSyncExternalStore(store.subscribe, store.count, () => null)

  return typeof window === 'undefined' || !window.speechSynthesis
    ? []
    : [
        ...new Set(
          window.speechSynthesis
            .getVoices()
            .filter((v) => v.localService)
            .map((v) => v.name),
        ),
      ]
}

/** The Bot's own choice, starting from what reads on this computer and no call. */
const ownVoice = (voice: BotVoice): Extract<BotVoice, { mode: 'custom' }> =>
  voice.mode === 'custom'
    ? voice
    : {
        mode: 'custom',
        speaks: voice.speaks,
        readAloud: { provider: 'device' },
        live: { enabled: false },
      }

/** The Voice block of a Bot's settings, for its maker, where the server keeps a voice per Bot. */
export function BotVoiceSection({
  teamId,
  bot,
  owned,
}: {
  teamId: string
  bot: string
  owned: boolean
}) {
  const userId = useCurrentUser()?.id ?? ''
  const voice = useVoiceCapabilities(userId, teamId)

  if (!owned || !voice) return null
  if (voice.botVoiceAreas?.version === 1)
    return (
      <SettingsCard title={t('Voice')}>
        <SettingsRow
          label={t('Voice for this Bot')}
          description={t('In Settings > Voice, select this Bot to see or change how it speaks.')}
          control={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => requestSettingsSection(VOICE_SETTINGS_SECTION)}
            >
              {t('Open Voice')}
            </Button>
          }
        />
      </SettingsCard>
    )

  return voice.botVoice ? (
    <LegacyBotVoice userId={userId} teamId={teamId} bot={bot} voice={voice} />
  ) : null
}

function LegacyBotVoice({
  userId,
  teamId,
  bot,
  voice,
}: {
  userId: string
  teamId: string
  bot: string
  voice: VoiceCapabilities
}) {
  const view = useBotVoice(userId, teamId, bot, true).data
  const keys = useVoiceKeys(userId, true)
  const save = useSaveBotVoice(userId, teamId, bot)
  const deviceVoices = useDeviceVoiceNames()
  const offers = useQuery(
    {
      queryKey: [...voiceKey(userId), 'speech-voices'],
      queryFn: () => window.api.mexericaSpeechVoices(),
      enabled: voice.speechVoices.length > 0,
    },
    queryClient,
  ).data

  if (!view) return null
  const current = view.voice
  const change = (next: BotVoice) => save.mutate(next)
  const own =
    current.mode === 'custom'
      ? { ...current, live: offeredBotLive(current.live, botCallProviders(voice)) }
      : null
  const readAloud = own?.readAloud
  const reader = readAloud?.provider ?? 'device'
  const readers = ['device', ...voice.tts]
  const pickReader = (value: string): BotReadAloud =>
    value === 'device'
      ? { provider: 'device' }
      : {
          provider: value as VoiceProvider,
          model: null,
          voice: offers?.[value as VoiceProvider]?.chosen.voice ?? '',
        }

  return (
    <SettingsCard
      title={t('Voice')}
      tag={<BotVoiceBadge badge={view.badge} />}
      description={t(
        'Read aloud: you hear a reply the Bot already wrote. Call: you talk to the Bot and it answers out loud, like a phone call.',
      )}
    >
      <SettingsRow
        label={t('This Bot can speak')}
        description={t('Lets people hear its replies. Off, it only answers in text.')}
        control={
          <Switch
            checked={current.speaks}
            disabled={save.isPending}
            label={t('This Bot can speak')}
            onChange={(speaks) => change({ ...current, speaks })}
          />
        }
      />
      {current.speaks && (
        <SettingsRow
          label={t('Which voice')}
          description={
            own
              ? t('A voice just for this Bot, chosen below.')
              : t('Uses the voice and calls you chose in Settings > Voice.')
          }
          control={
            <AppSelect
              size="sm"
              className="w-52"
              value={current.mode}
              options={[
                { value: 'default', label: t('Account default') },
                { value: 'custom', label: t('Own voice') },
              ]}
              onValueChange={(mode) =>
                change(mode === 'custom' ? ownVoice(current) : { mode: 'default', speaks: true })
              }
              ariaLabel={t('Which voice')}
            />
          }
        />
      )}
      {current.speaks && own && (
        <>
          <SettingsRow
            label={t('Reads replies with')}
            control={
              <AppSelect
                size="sm"
                className="w-52"
                value={reader}
                options={readers.map((value) => ({
                  value,
                  label:
                    value === 'device'
                      ? t("This computer's voice")
                      : VOICE_PROVIDER_INFO[value as VoiceProvider].name,
                }))}
                onValueChange={(value) => change({ ...own, readAloud: pickReader(value) })}
                ariaLabel={t('Reads replies with')}
              />
            }
          >
            {readAloud?.provider === 'device' && deviceVoices.length > 0 && (
              <SettingsSubRow label={t('Computer voice')}>
                <AppSelect
                  size="sm"
                  className="w-52"
                  value={readAloud.voice ?? DEFAULT_VOICE}
                  options={[
                    { value: DEFAULT_VOICE, label: t('Default voice') },
                    ...deviceVoices.map((name) => ({ value: name, label: name })),
                  ]}
                  onValueChange={(name) =>
                    change({
                      ...own,
                      readAloud: name
                        ? { provider: 'device', voice: name }
                        : { provider: 'device' },
                    })
                  }
                  ariaLabel={t('Computer voice')}
                />
              </SettingsSubRow>
            )}
            {readAloud && readAloud.provider !== 'device' && offers?.[readAloud.provider] && (
              <SettingsSubRow label={t('Reading voice')}>
                <AppSelect
                  size="sm"
                  className="w-52"
                  value={readAloud.voice}
                  options={(offers[readAloud.provider]?.voices ?? []).map((name) => ({
                    value: name,
                    label: voiceLabel(name, offers[readAloud.provider]?.labels),
                  }))}
                  onValueChange={(name) =>
                    change({ ...own, readAloud: { ...readAloud, voice: name } })
                  }
                  ariaLabel={t('Reading voice')}
                />
              </SettingsSubRow>
            )}
            {readAloud && readAloud.provider !== 'device' && readAloud.voice && (
              <div className="flex justify-end">
                <VoiceSampleButton
                  provider={readAloud.provider}
                  choice={{ model: readAloud.model, voice: readAloud.voice }}
                />
              </div>
            )}
            {readAloud && readAloud.provider !== 'device' && (
              <ProviderVoiceNotice provider={readAloud.provider} />
            )}
          </SettingsRow>
          <BotLiveRows
            userId={userId}
            voice={voice}
            keys={keys}
            live={own.live}
            onChange={(live) => change({ ...own, live })}
          />
        </>
      )}
      <p className="px-4 py-3 text-[12px] text-tertiary">
        {t('Who pays: whoever listens or calls uses their own voice key.')}
      </p>
    </SettingsCard>
  )
}
