import { Square, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { activeReserve } from '../../../shared/mexerica/voice/voice-reserve'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { botReadAloud, botSpeaks } from './bot-voice'
import { useOwnVoiceBot } from './own-voice-bots'
import { VOICE_PROVIDER_INFO } from './providers'
import {
  onReadingChange,
  readAloud,
  readAloudVoice,
  NoLocalVoice,
  readingId,
  savedReadAloudVoice,
  speakableText,
  stopReading,
} from './read-aloud'
import { useBotVoice } from './use-bot-voice'
import { readBotArea, useBotArea } from './use-bot-voice-areas'
import { refreshVoiceCapabilities, useVoiceCapabilities, useVoiceKeys } from './use-voice'
import { accountReserveFor } from './use-voice-reserve'
import { currentVoiceToTextAccount } from './voice-to-text'

import type { CloudRead } from '../../../shared/mexerica/voice/bot-voice-areas'

function reservePlayback(
  reserve: { revision: string; provider: CloudRead['provider'] } | undefined,
) {
  return (
    reserve && {
      revision: reserve.revision,
      used: () =>
        toast.info(
          t('Reserve service used: {provider}', {
            provider: VOICE_PROVIDER_INFO[reserve.provider].name,
          }),
        ),
    }
  )
}

/**
 * "Listen" under a Bot's reply, shown only while the server offers voice. The Bot that answered
 * reads with its own voice where it has one, else with the account's choice on this computer; a
 * Bot that does not speak shows no button.
 */
export function ReadAloudButton({
  text,
  bot,
}: {
  text: string
  bot?: { teamId: string; sessionId: string }
}) {
  // The reply itself names the reading, so it stays the same across remounts and conversation switches.
  const id = text
  const user = useCurrentUser()
  const checking = useRef(false)
  const voice = useVoiceCapabilities(user?.id ?? '', bot?.teamId)
  const scoped = Boolean(voice?.botVoiceAreas && bot)
  const userId = user?.id ?? ''
  const teamId = bot?.teamId ?? ''
  const botId = bot?.sessionId ?? ''
  const owned = useOwnVoiceBot(userId, teamId, botId, scoped)
  const version = voice?.reserve?.readAloud ? 1 : undefined
  const area = useBotArea(userId, teamId, 'readAloud', botId, owned === true, version).data
  const [, changed] = useState(0)
  const botVoice = useBotVoice(
    user?.id ?? '',
    bot?.teamId ?? '',
    bot?.sessionId ?? '',
    Boolean(!scoped && voice?.botVoice && bot),
  ).data
  const own = scoped ? undefined : botReadAloud(botVoice)
  const chosen = own ? own.provider : savedReadAloudVoice(user?.id ?? '')
  const keys = useVoiceKeys(user?.id ?? '', Boolean(voice) && chosen !== 'device')
  const reading = useSyncExternalStore(onReadingChange, readingId, readingId) === id

  useEffect(() => {
    // A choice made in another window applies here too.
    const refresh = () => changed((count) => count + 1)

    window.addEventListener('storage', refresh)

    return () => window.removeEventListener('storage', refresh)
  }, [])

  if (!user || !voice || !speakableText(text)) return null
  if (!scoped && !botSpeaks(botVoice)) return null
  if (!reading && (owned === undefined || (owned && area?.value.enabled !== true))) return null
  const label = reading ? t('Stop reading') : t('Read aloud')

  const toggle = () => {
    if (reading) {
      stopReading()

      return
    }
    if (checking.current) return
    checking.current = true
    const account = version ? (currentVoiceToTextAccount(userId) ?? undefined) : undefined
    const withdrawn = () => refreshVoiceCapabilities(user.id)
    // Read at the click, so a voice changed since this button rendered is never billed.
    const accountReading = async () => {
      const reader = readAloudVoice(savedReadAloudVoice(user.id), voice, keys)
      const reserve =
        reader !== 'device' && (await accountReserveFor(userId, 'readAloud', voice.reserve, reader))

      return readAloud(id, text, reader, undefined, withdrawn, undefined, {
        reserve: reservePlayback(reserve || undefined),
        account,
      })
    }
    const started = owned
      ? (async () => {
          const { value, reserve, revision } = await readBotArea(
            userId,
            teamId,
            'readAloud',
            botId,
            version,
          )

          if (!value.enabled) return
          const { choice } = value

          if (!choice) return accountReading()
          if (choice.provider === 'device')
            return readAloud(id, text, 'device', undefined, undefined, choice.voice)

          return readAloud(id, text, choice.provider, undefined, undefined, undefined, {
            bot: { teamId, botId, revision },
            reserve: reservePlayback(
              activeReserve(
                'readAloud',
                voice.reserve,
                { value: reserve ?? null, revision },
                choice.provider,
              ),
            ),
            account,
          })
        })()
      : own
        ? own.provider === 'device'
          ? readAloud(id, text, 'device', undefined, withdrawn, own.voice)
          : readAloud(
              id,
              text,
              readAloudVoice(own.provider, voice, keys),
              { model: own.model, voice: own.voice },
              withdrawn,
            )
        : accountReading()

    void started
      .catch((err: unknown) => {
        if (err instanceof NoLocalVoice)
          toast.error(
            t('Could not read the reply aloud'),
            t(
              'Install a voice for your language in your system settings, or choose a provider voice in Settings > Voice.',
            ),
          )
        else if (scoped)
          toast.apiError(t('Could not read the reply aloud'), err, {
            fallback: t('Something went wrong'),
            safeDescription: (code) =>
              code === 'voice_key_missing' ? t('No key saved yet.') : t('Something went wrong'),
          })
        else toast.apiError(t('Could not read the reply aloud'), err)
      })
      .finally(() => {
        checking.current = false
      })
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      aria-pressed={reading}
      className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-state-hover hover:text-main outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
    >
      {reading ? (
        <Square className="h-3.5 w-3.5" strokeWidth={1.8} />
      ) : (
        <Volume2 className="h-3.5 w-3.5" strokeWidth={1.8} />
      )}
    </button>
  )
}
