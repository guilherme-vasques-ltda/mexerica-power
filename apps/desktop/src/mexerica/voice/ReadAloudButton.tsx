import { Square, Volume2 } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { botReadAloud, botSpeaks } from './bot-voice'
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
import { refreshVoiceCapabilities, useVoiceCapabilities, useVoiceKeys } from './use-voice'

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
  const voice = useVoiceCapabilities(user?.id ?? '')
  const [, changed] = useState(0)
  const botVoice = useBotVoice(
    user?.id ?? '',
    bot?.teamId ?? '',
    bot?.sessionId ?? '',
    Boolean(voice?.botVoice && bot),
  ).data
  const own = botReadAloud(botVoice)
  const chosen = own ? own.provider : savedReadAloudVoice(user?.id ?? '')
  const keys = useVoiceKeys(user?.id ?? '', Boolean(voice) && chosen !== 'device')
  const reading = useSyncExternalStore(onReadingChange, readingId, readingId) === id

  useEffect(() => {
    // A choice made in another window applies here too.
    const refresh = () => changed((count) => count + 1)

    window.addEventListener('storage', refresh)

    return () => window.removeEventListener('storage', refresh)
  }, [])

  if (!user || !voice || !botSpeaks(botVoice) || !speakableText(text)) return null
  const label = reading ? t('Stop reading') : t('Read aloud')

  const toggle = () => {
    if (reading) {
      stopReading()

      return
    }
    const withdrawn = () => refreshVoiceCapabilities(user.id)
    // Read at the click, so a voice changed since this button rendered is never billed.
    const started = own
      ? own.provider === 'device'
        ? readAloud(id, text, 'device', undefined, withdrawn, own.voice)
        : readAloud(
            id,
            text,
            readAloudVoice(own.provider, voice, keys),
            { model: own.model, voice: own.voice },
            withdrawn,
          )
      : readAloud(
          id,
          text,
          readAloudVoice(savedReadAloudVoice(user.id), voice, keys),
          undefined,
          withdrawn,
        )

    started.catch((err: unknown) => {
      if (err instanceof NoLocalVoice)
        toast.error(
          t('Could not read the reply aloud'),
          t(
            'Install a voice for your language in your system settings, or choose a provider voice in Settings > Voice.',
          ),
        )
      else toast.apiError(t('Could not read the reply aloud'), err)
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
