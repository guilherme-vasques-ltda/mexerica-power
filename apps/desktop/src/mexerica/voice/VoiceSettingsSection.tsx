import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { VoiceBlocksScreen } from './blocks/VoiceBlocksScreen'
import { keysOnlyToRemove } from './contract'
import { LiveCallSetting } from './LiveCallSetting'
import { VOICE_PROVIDER_INFO } from './providers'
import { ReadAloudSetting } from './ReadAloudSetting'
import { LIVE_CALL_PROVIDERS, saveLiveCallPicks, savedLiveCallPicks } from './realtime-contract'
import { SettingsCard, SettingsRow } from './SettingsCard'
import { TranscriptionSettings } from './TranscriptionSettings'
import { useSavedVoiceKeys, useVoiceCapabilities, useVoiceKeys } from './use-voice'
import { liveVoiceState, saveVoiceEngine, savedVoiceEngine, shownVoiceEngine } from './voice-engine'
import { currentVoiceToTextAccount, pickedVoiceProvider, savedVoiceToText } from './voice-to-text'
import { SavedVoiceKeys, VoiceKeys } from './VoiceKeys'
import { VoiceToTextSetting } from './VoiceToTextSetting'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'

const minutes = (seconds: number) => Math.max(1, Math.floor(seconds / 60))

/** The title, one line on privacy, and the rest behind "Learn more". */
function VoiceIntro({ voice, compact = false }: { voice: VoiceCapabilities; compact?: boolean }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="mb-2">
      {!compact && <h1 className="text-[20px] font-semibold text-main">{t('Voice')}</h1>}
      <p
        className={
          compact ? 'mt-1 max-w-prose text-[13px] text-secondary' : 'mt-1 text-[13px] text-tertiary'
        }
      >
        {compact
          ? t('Connected services receive the audio or text they use and may charge your account.')
          : t('Mexerica never stores the audio; only the text joins the conversation.')}{' '}
        <button
          type="button"
          className="text-secondary underline hover:text-main"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? t('Show less') : t('Learn more')}
        </button>
      </p>
      {open && (
        <div className="mt-3 space-y-2 text-[12px] text-tertiary">
          <p>
            {t(
              'Talk with your Bots and hear their replies. In a call, audio goes straight from this device to the voice provider; dictation and read aloud with your key pass through this server, which keeps nothing. Mexerica never stores the audio; only the text joins the conversation.',
            )}
          </p>
          <p>
            {t(
              'Live calls and provider voices use your own key, billed by the provider to you. The key is checked, then stored encrypted on the server; it is never shown again, and never reaches your Bots or the chat.',
            )}
          </p>
          <p>
            {t(
              'Talk with the Bot like a phone call, with the phone button beside the microphone. The voice takes your requests to the Bot and reads its answers; the Bot keeps its tools and approvals. Calls and previews are billed to your key.',
            )}
          </p>
          <p>
            {t(
              "In a call, the Bot's spoken answers go to the voice provider of your key. They may quote the conversation, files and tool results.",
            )}
          </p>
          <p>
            {t(
              'Used by the microphone in the message box. A provider is billed to your key and gets the recording through this server, which keeps nothing.',
            )}
          </p>
          <p>
            {t(
              'Used by the listen button under each reply. A provider voice is billed to your key; the computer’s voice is free and stays on this computer.',
            )}
          </p>
          <p>
            {t('Calls end after {minutes} min, or after {seconds} s of silence.', {
              minutes: minutes(voice.limits.maxCallSeconds),
              seconds: voice.limits.silenceSeconds,
            })}
          </p>
        </div>
      )}
      {voice.insecureServer && (
        <p className="mt-2 text-[12px] text-secondary">
          {t(
            'Voice needs a server with HTTPS. This server uses plain HTTP, so voice is off here to keep your keys and messages private.',
          )}
        </p>
      )}
    </div>
  )
}

/** Live voice with the engine: ready, or faded with what is missing, as on the chat's button. */
function LiveVoiceRow({
  voice,
  keys,
  engine,
}: {
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  engine: VoiceProvider | undefined
}) {
  const state = liveVoiceState(voice, keys, engine)
  const callers = (voice.relay?.providers ?? []).filter((provider) =>
    LIVE_CALL_PROVIDERS.includes(provider),
  )
  const names = callers.map((provider) => VOICE_PROVIDER_INFO[provider].name).join(', ')
  const why = {
    ready: t('Talk with the Bot like a phone call, with the button beside the microphone.'),
    off: t('Live voice is not available on this server.'),
    'keys-unread': t('Loading your saved keys…'),
    engine: t('Live voice works with {providers}. Pick one as the engine.', { providers: names }),
    key: t('Save a working key for {providers} below to call your Bots.', {
      providers: engine ? VOICE_PROVIDER_INFO[engine].name : names,
    }),
  }[state]

  return (
    <SettingsRow
      label={t('Live voice')}
      description={why}
      muted={state !== 'ready'}
      control={
        <span
          className={state === 'ready' ? 'text-[12px] text-success' : 'text-[12px] text-tertiary'}
        >
          {state === 'ready' ? t('Ready') : t('Off')}
        </span>
      }
    />
  )
}

export function VoiceSettingsSection({ userId, teamId }: { userId: string; teamId?: string }) {
  const voice = useVoiceCapabilities(userId, teamId)
  const keys = useVoiceKeys(userId, Boolean(voice?.keys.length))
  const saved = useSavedVoiceKeys(userId, !voice?.keys.length)
  const [picked, setPicked] = useState(() => savedVoiceEngine(userId))
  const removableKeys = keysOnlyToRemove(voice, saved.keys)
  const removableOffline = !voice?.keys.length && saved.offline
  const removable = (removableKeys.length > 0 || removableOffline) && (
    <SavedVoiceKeys
      userId={userId}
      keys={removableKeys}
      offline={removableOffline}
      onRetry={saved.retry}
      hideKeySuffix={voice?.settingsV2}
    />
  )

  if (voice?.settingsV2)
    return (
      <VoiceBlocksScreen
        userId={userId}
        teamId={teamId}
        voice={voice}
        keys={keys}
        intro={<VoiceIntro voice={voice} compact />}
        removable={removable}
      />
    )

  // A provider picked earlier keeps the choice reachable, so the person can go back to standard
  // dictation even where the server no longer offers voice to text.
  const pickedProvider = pickedVoiceProvider(savedVoiceToText(currentVoiceToTextAccount(userId)))

  if (!voice)
    return pickedProvider ? (
      <div>
        <VoiceToTextSetting userId={userId} voice={null} keys={undefined} />
        {removable}
        <TranscriptionSettings userId={userId} />
      </div>
    ) : (
      <div>
        {removable}
        <TranscriptionSettings userId={userId} />
      </div>
    )

  const engine = shownVoiceEngine(voice.keys, picked, keys, savedLiveCallPicks(userId).provider)
  const chooseEngine = (value: string) => {
    const next = voice.keys.find((provider) => provider === value)

    if (!next) return
    saveVoiceEngine(userId, next)
    // A live engine becomes the call's provider; another engine leaves the call as it was.
    if (LIVE_CALL_PROVIDERS.includes(next))
      saveLiveCallPicks(userId, { ...savedLiveCallPicks(userId), provider: next })
    setPicked(next)
  }

  return (
    <div>
      <VoiceIntro voice={voice} />
      <SettingsCard>
        {engine && (
          <SettingsRow
            label={t('Engine')}
            control={
              <AppSelect
                size="sm"
                className="w-52"
                value={engine}
                options={voice.keys.map((provider) => ({
                  value: provider,
                  label: VOICE_PROVIDER_INFO[provider].name,
                }))}
                onValueChange={chooseEngine}
                ariaLabel={t('Engine')}
              />
            }
          />
        )}
        <LiveVoiceRow voice={voice} keys={keys} engine={engine} />
        {(voice.stt.length > 0 || pickedProvider) && (
          <VoiceToTextSetting userId={userId} voice={voice} keys={keys} />
        )}
        {voice.tts.length > 0 && (
          <ReadAloudSetting
            userId={userId}
            providers={voice.tts}
            choices={voice.speechVoices}
            keys={keys}
            voice={voice}
          />
        )}
      </SettingsCard>
      {engine && (
        <SettingsCard
          title={VOICE_PROVIDER_INFO[engine].name}
          footer={t('Billed to your own key. It is stored encrypted and never shown again.')}
        >
          <VoiceKeys userId={userId} provider={engine} />
          {voice.relay && (
            <LiveCallSetting
              key={engine}
              userId={userId}
              voice={voice}
              keys={keys}
              engine={engine}
            />
          )}
        </SettingsCard>
      )}
      {removable}
      <TranscriptionSettings userId={userId} />
    </div>
  )
}
