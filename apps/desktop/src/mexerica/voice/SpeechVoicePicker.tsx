import { useMutation, useQuery } from '@tanstack/react-query'
import { Square, Volume2 } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { onReadingChange, readAloud, readingId, stopReading } from './read-aloud'
import { voiceLabel } from './speech-voices'
import { voiceKey } from './use-voice'

import type { VoiceProvider } from './contract'
import type { SpeechChoice, SpeechVoiceOffer } from './speech-voices'

const PREVIEW = 'mexerica-voice-preview'

type Offers = Partial<Record<VoiceProvider, SpeechVoiceOffer>>

/**
 * The model and voice a provider reads with, saved for the person on the server, and a short
 * preview read with what is shown, billed to the person's key like any reading.
 */
export function SpeechVoicePicker({
  userId,
  provider,
}: {
  userId: string
  provider: VoiceProvider
}) {
  const queryKey = [...voiceKey(userId), 'speech-voices']
  const query = useQuery(
    { queryKey, queryFn: () => window.api.mexericaSpeechVoices() },
    queryClient,
  )
  const save = useMutation(
    {
      mutationFn: (choice: SpeechChoice) => window.api.mexericaSaveSpeechVoice(provider, choice),
      networkMode: 'always',
      onError: (err) =>
        toast.apiError(t('Could not save the voice'), err, { fallback: t('Something went wrong') }),
      onSuccess: (chosen) =>
        queryClient.setQueryData<Offers>(queryKey, (offers) => {
          const offer = offers?.[provider]

          return offer ? { ...offers, [provider]: { ...offer, chosen } } : offers
        }),
    },
    queryClient,
  )
  const previewing = useSyncExternalStore(onReadingChange, readingId) === PREVIEW
  const offer = query.data?.[provider]

  if (query.isError)
    return (
      <div className="flex items-center gap-2 text-[12px] text-tertiary">
        {t('Could not load the voices')}
        <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!offer) return null
  const shown = (save.isPending ? save.variables : undefined) ?? offer.chosen
  const pick = (change: Partial<SpeechChoice>) => {
    stopReading()
    save.mutate({ ...shown, ...change })
  }
  const preview = () => {
    if (previewing) {
      stopReading()

      return
    }
    readAloud(
      PREVIEW,
      t('Hi! This is the voice that will read the replies to you.'),
      provider,
      shown,
    ).catch((err: unknown) => toast.apiError(t('Could not play the preview'), err))
  }

  return (
    <div className="space-y-2">
      {offer.models.length > 1 && (
        <AppSelect
          value={shown.model ?? ''}
          options={offer.models.map((model) => ({ value: model, label: model }))}
          onValueChange={(model) => pick({ model })}
          ariaLabel={t('Model')}
          disabled={save.isPending}
        />
      )}
      <div className="flex items-center gap-2">
        <AppSelect
          className="flex-1"
          value={shown.voice}
          options={offer.voices.map((voice) => ({ value: voice, label: voiceLabel(voice) }))}
          onValueChange={(voice) => pick({ voice })}
          ariaLabel={t('Voice')}
          disabled={save.isPending}
        />
        <Button size="sm" variant="secondary" onClick={preview} aria-pressed={previewing}>
          {previewing ? (
            <Square className="h-3.5 w-3.5" strokeWidth={1.8} />
          ) : (
            <Volume2 className="h-3.5 w-3.5" strokeWidth={1.8} />
          )}
          {previewing ? t('Stop preview') : t('Listen to a preview')}
        </Button>
      </div>
    </div>
  )
}
