import { Square, Volume2 } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { stopVoiceSample, VOICE_SAMPLE_ID } from './preview-turn'
import { voiceModelProviderName } from './providers'
import { onReadingChange, readAloud, readingId } from './read-aloud'

import type { VoiceModelProvider } from '../../../shared/mexerica/voice/model-catalog'
import type { SpeechChoice } from './speech-voices'

/**
 * A short preview read with the provider, model and voice shown, billed to the key of whoever
 * clicks, like any reading, and never kept. Clicking again, or any other reading, stops it.
 */
export function VoiceSampleButton({
  provider,
  choice,
  sample = t('Hi! This is the voice that will read the replies to you.'),
  account,
}: {
  provider: VoiceModelProvider
  choice: SpeechChoice
  sample?: string
  account?: string
}) {
  const playing = useSyncExternalStore(onReadingChange, readingId, readingId) === VOICE_SAMPLE_ID
  const toggle = () => {
    if (playing) {
      stopVoiceSample()

      return
    }
    readAloud(
      VOICE_SAMPLE_ID,
      sample,
      provider,
      choice,
      undefined,
      undefined,
      account ? { catalog: 'preview', account } : undefined,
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

export function VoiceModelSample({
  account,
  provider,
  choice,
}: {
  account: string
  provider: VoiceModelProvider
  choice: SpeechChoice
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <VoiceSampleButton provider={provider} choice={choice} account={account} />
      <p className="text-[12px] text-secondary">
        {t('The preview is a short sentence in this voice, billed to your key.')}
      </p>
    </div>
  )
}

/** What a person should know before a provider reads aloud: the voice is AI and the text leaves. */
export function ProviderVoiceNotice({ provider }: { provider: VoiceModelProvider }) {
  return (
    <p className="text-[12px] text-tertiary">
      {t(
        'This voice is made by AI. The text of each reply you listen to is sent to {provider}, using your key.',
        { provider: voiceModelProviderName(provider) },
      )}
    </p>
  )
}
