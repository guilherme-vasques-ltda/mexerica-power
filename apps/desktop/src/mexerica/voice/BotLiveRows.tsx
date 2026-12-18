import { useQuery } from '@tanstack/react-query'

import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { VOICE_PROVIDER_INFO } from './providers'
import { LIVE_CALL_PROVIDERS, liveCallKeyRevision, liveCallOptionsKey } from './realtime-contract'
import { SettingsRow } from './SettingsCard'
import { voiceKey } from './use-voice'

import type { BotLive } from './bot-voice'
import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'

/** Whether people may call the Bot, with only the services this server can put on a call. */
export function BotLiveRows({
  userId,
  voice,
  keys,
  live,
  onChange,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  live: BotLive
  onChange: (live: BotLive) => void
}) {
  const offered = (voice.relay?.providers ?? []).filter((p) => LIVE_CALL_PROVIDERS.includes(p))
  const provider = live.provider && offered.includes(live.provider) ? live.provider : offered[0]
  const options = useQuery(
    {
      queryKey: liveCallOptionsKey(voiceKey(userId), provider, liveCallKeyRevision(keys, provider)),
      queryFn: () => (provider ? window.api.mexericaLiveCallOptions(provider) : undefined),
      enabled: live.enabled && Boolean(provider && liveCallKeyRevision(keys, provider)),
      staleTime: 24 * 60 * 60 * 1000,
      retry: false,
    },
    queryClient,
  ).data

  if (!provider)
    return (
      <SettingsRow
        label={t('Live conversation (costs more)')}
        description={t('Live conversation is not available on this server right now.')}
        muted
      />
    )

  return (
    <SettingsRow
      label={t('Live conversation (costs more)')}
      description={t('People can call this Bot and it answers out loud right away.')}
      control={
        <Switch
          checked={live.enabled}
          label={t('Live conversation (costs more)')}
          onChange={(enabled) => onChange(enabled ? { enabled, provider } : { enabled })}
        />
      }
    >
      {live.enabled && (
        <>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] text-secondary">{t('Who answers the call')}</span>
            <AppSelect
              size="sm"
              className="w-44"
              value={provider}
              options={offered.map((p) => ({ value: p, label: VOICE_PROVIDER_INFO[p].name }))}
              onValueChange={(value) =>
                onChange({ enabled: true, provider: value as VoiceProvider })
              }
              ariaLabel={t('Who answers the call')}
            />
          </div>
          {options && options.voices.length > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12px] text-secondary">{t('Call voice')}</span>
              <AppSelect
                size="sm"
                className="w-44"
                value={
                  live.voice && options.voices.includes(live.voice)
                    ? live.voice
                    : options.defaultVoice
                }
                options={options.voices.map((name) => ({ value: name, label: name }))}
                onValueChange={(name) => onChange({ ...live, provider, voice: name })}
                ariaLabel={t('Call voice')}
              />
            </div>
          )}
        </>
      )}
    </SettingsRow>
  )
}
