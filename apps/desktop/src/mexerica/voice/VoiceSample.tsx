import { Square, Volume2 } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { VOICE_PROVIDER_INFO } from './providers'
import { onReadingChange, readAloud, readingId, stopReading } from './read-aloud'

import type { VoiceProvider } from './contract'
import type { SpeechChoice } from './speech-voices'

const SAMPLE = 'mexerica-voice-preview'

/**
 * A short preview read with the provider, model and voice shown, billed to the key of whoever
 * clicks, like any reading, and never kept. Clicking again, or any other reading, stops it.
 */
export function VoiceSampleButton({
  provider,
  choice,
}: {
  provider: VoiceProvider
  choice: SpeechChoice
}) {
  const playing = useSyncExternalStore(onReadingChange, readingId, readingId) === SAMPLE
  const toggle = () => {
    if (playing) {
      stopReading()

      return
    }
    readAloud(
      SAMPLE,
      t('Hi! This is the voice that will read the replies to you.'),
      provider,
      choice,
    ).catch((err: unknown) => toast.apiError(t('Could not play the preview'), err))
  }

  return (
    <Button size="sm" variant="secondary" onClick={toggle} aria-pressed={playing}>
      {playing ? (
        <Square className="h-3.5 w-3.5" strokeWidth={1.8} />
      ) : (
        <Volume2 className="h-3.5 w-3.5" strokeWidth={1.8} />
      )}
      {playing ? t('Stop preview') : t('Listen to a preview')}
    </Button>
  )
}

/** What a person should know before a provider reads aloud: the voice is AI and the text leaves. */
export function ProviderVoiceNotice({ provider }: { provider: VoiceProvider }) {
  return (
    <p className="text-[12px] text-tertiary">
      {t(
        'This voice is made by AI. The text of each reply you listen to is sent to {provider}, using your key.',
        { provider: VOICE_PROVIDER_INFO[provider].name },
      )}
    </p>
  )
}
