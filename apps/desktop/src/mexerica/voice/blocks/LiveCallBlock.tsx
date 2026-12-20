import { useState } from 'react'

import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { LiveCallSetting } from '../LiveCallSetting'
import { VOICE_PROVIDER_INFO } from '../providers'
import {
  LIVE_CALL_PROVIDERS,
  liveCallBlocker,
  saveLiveCallPicks,
  savedLiveCallPicks,
} from '../realtime-contract'
import { SettingsCard, SettingsRow } from '../SettingsCard'

import { shownLiveCallProvider } from './voice-blocks'
import { ProviderTag } from './VoiceTag'

import type { VoiceCapabilities, VoiceKey } from '../contract'

const minutes = (seconds: number) => Math.max(1, Math.floor(seconds / 60))

/** A call with the Bot: its own provider, model, voice and silence; off until the server carries it. */
export function LiveCallBlock({
  userId,
  voice,
  keys,
  active,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  active: boolean
}) {
  const offered = (voice.relay?.providers ?? []).filter((provider) =>
    LIVE_CALL_PROVIDERS.includes(provider),
  )
  const [provider, setProvider] = useState(() => shownLiveCallProvider(offered, userId, keys))
  const shown = provider && offered.includes(provider) ? provider : offered.at(0)
  const blocked = liveCallBlocker(voice, keys)
  const choose = (value: string) => {
    const next = offered.find((entry) => entry === value)

    if (!next) return
    saveLiveCallPicks(userId, { ...savedLiveCallPicks(userId), provider: next })
    setProvider(next)
  }

  return (
    <SettingsCard
      title={t('Live conversation')}
      description={t(
        'Use the phone beside the chat microphone for a more natural conversation: speak and hear the Bot answer right away.',
      )}
    >
      {!shown ? (
        <p role="status" className="px-4 py-3 text-[12px] text-tertiary">
          {t('Live conversation is not available on this server right now.')}
        </p>
      ) : (
        <>
          <SettingsRow
            label={t('Who answers the call')}
            description={blocked === 'keys-unread' ? t('Loading your saved keys…') : undefined}
            control={
              <div className="flex items-center gap-2">
                <ProviderTag provider={shown} keys={keys} />
                <AppSelect
                  size="sm"
                  className="w-40"
                  value={shown}
                  options={offered.map((entry) => ({
                    value: entry,
                    label: VOICE_PROVIDER_INFO[entry].name,
                  }))}
                  onValueChange={choose}
                  ariaLabel={t('Who answers the call')}
                />
              </div>
            }
          />
          <LiveCallSetting
            key={shown}
            userId={userId}
            voice={voice}
            keys={keys}
            engine={shown}
            active={active}
          />
          <div className="space-y-1 px-4 py-3 text-[12px] text-tertiary">
            <p>
              {t(
                "In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results.",
              )}
            </p>
            <p>
              {t('Calls end after {minutes} min, or after {seconds} s of silence.', {
                minutes: minutes(voice.limits.maxCallSeconds),
                seconds: voice.limits.silenceSeconds,
              })}
            </p>
          </div>
        </>
      )}
    </SettingsCard>
  )
}
