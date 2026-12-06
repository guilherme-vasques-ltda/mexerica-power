import { useQuery } from '@tanstack/react-query'
import { Loader2, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { SubHeader } from '../../views/settings/shared'

import { liveCallErrorText } from './live-call-errors'
import { GeminiTermsCard } from './live-call/GeminiTerms'
import { previewPlayer } from './preview-player'
import { exclusivePreview } from './preview-turn'
import { VOICE_PROVIDER_INFO } from './providers'
import {
  liveCallKeyRevision,
  liveCallOptionsKey,
  liveCallProviders,
  pickedChoice,
  pickedProvider,
  pickedSilence,
  saveLiveCallPicks,
  savedLiveCallPicks,
} from './realtime-contract'
import { voiceKey } from './use-voice'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'
import type { LiveCallPicks } from './realtime-contract'

/**
 * What the picked provider does with a call beyond the voice: OpenAI bills a text model for the
 * actions too; Google's terms for the free tier are accepted once, before the first Gemini call.
 */
function LiveCallProviderNote({
  provider,
  userId,
}: {
  provider: VoiceProvider | undefined
  userId: string
}) {
  if (provider === 'openai') {
    return (
      <p className="text-[12px] text-tertiary">
        {t('Actions you ask for by voice also use an OpenAI text model, billed to this same key.')}
      </p>
    )
  }
  if (provider === 'google') return <GeminiTermsCard userId={userId} />

  return null
}

/** Live calls on this computer: provider, model of the person's account, voice and its preview. */
export function LiveCallSetting({
  userId,
  voice,
  keys,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
}) {
  const [picks, setPicks] = useState<LiveCallPicks>(() => savedLiveCallPicks(userId))
  const [previewing, setPreviewing] = useState(false)
  const player = useRef<ReturnType<typeof previewPlayer> | null>(null)
  const request = useRef<string | null>(null)
  const turn = useRef<ReturnType<typeof exclusivePreview> | null>(null)
  const providers = liveCallProviders(voice, keys)
  const provider = pickedProvider(providers, picks)

  useEffect(() => {
    const current = previewPlayer()
    const stopRequest = () => {
      if (request.current) void window.api.mexericaStopLiveCallPreview(request.current)
      request.current = null
    }
    const exclusive = exclusivePreview(() => {
      current.stop()
      stopRequest()
    })

    player.current = current
    turn.current = exclusive

    return () => {
      exclusive.close()
      current.close()
      player.current = null
      turn.current = null
      stopRequest()
    }
  }, [])
  const options = useQuery(
    {
      queryKey: liveCallOptionsKey(voiceKey(userId), provider, liveCallKeyRevision(keys, provider)),
      queryFn: () => (provider ? window.api.mexericaLiveCallOptions(provider) : undefined),
      enabled: Boolean(provider),
      staleTime: 24 * 60 * 60 * 1000,
      retry: false,
    },
    queryClient,
  )

  if (!voice.relay) return null
  const { relay } = voice
  const silence = pickedSilence(relay.silenceChoices, picks)
  const choice = pickedChoice(options.data, provider === picks.provider ? picks : {})
  const pick = (change: LiveCallPicks) => {
    const next = { ...picks, provider, ...choice, ...change }

    saveLiveCallPicks(userId, next)
    setPicks(next)
  }
  const preview = async () => {
    if (!provider || !choice.voice || previewing) return
    const requestId = crypto.randomUUID()

    turn.current?.start()
    request.current = requestId
    setPreviewing(true)
    try {
      const { type, audio } = await window.api.mexericaLiveCallPreview(
        requestId,
        provider,
        choice.voice,
        locale,
        choice.model,
      )

      if (request.current !== requestId) return
      await player.current?.play(audio, type)
    } catch (error) {
      // Leaving the screen stops the preview; that is not a failure to show.
      if (request.current !== requestId) return
      toast.apiError(t('Could not play the preview'), error, {
        fallback: liveCallErrorText(undefined),
      })
    } finally {
      if (request.current === requestId) request.current = null
      setPreviewing(false)
    }
  }

  return (
    <div className="mt-8 space-y-2">
      <SubHeader title={t('Live call')} />
      <p className="text-[12px] text-tertiary">
        {t(
          'Talk with the Bot like a phone call, with the phone button beside the microphone. The voice takes your requests to the Bot and reads its answers; the Bot keeps its tools and approvals. Calls and previews are billed to your key.',
        )}
      </p>
      {providers.length === 0 ? (
        <p className="text-[12px] text-secondary">
          {t('Save a working key for {providers} below to call your Bots.', {
            providers: relay.providers.map((entry) => VOICE_PROVIDER_INFO[entry].name).join(', '),
          })}
        </p>
      ) : (
        <>
          <AppSelect
            value={provider ?? ''}
            options={providers.map((entry) => ({
              value: entry,
              label: VOICE_PROVIDER_INFO[entry].name,
            }))}
            onValueChange={(value) =>
              pick({
                provider: providers.find((entry) => entry === value),
                model: undefined,
                voice: undefined,
              })
            }
            ariaLabel={t('Provider')}
          />
          <LiveCallProviderNote provider={provider} userId={userId} />
          {relay.silenceChoices.length > 0 && (
            <AppSelect
              value={String(silence ?? '')}
              options={[
                {
                  value: '',
                  label: t('End after {seconds} s of silence (server default)', {
                    seconds: voice.limits.silenceSeconds,
                  }),
                },
                ...relay.silenceChoices.map((seconds) => ({
                  value: String(seconds),
                  label: t('End after {seconds} s of silence', { seconds }),
                })),
              ]}
              onValueChange={(value) =>
                pick({ silenceSeconds: relay.silenceChoices.find((s) => String(s) === value) })
              }
              ariaLabel={t('Silence before the call ends')}
            />
          )}
          {options.isLoading && <Loader2 className="h-4 w-4 animate-spin text-tertiary" />}
          {options.isError && (
            <p className="text-[12px] text-secondary">
              {t('Could not read the models of your key.')}{' '}
              <button type="button" className="underline" onClick={() => void options.refetch()}>
                {t('Try again')}
              </button>
            </p>
          )}
          {options.data && (
            <>
              <AppSelect
                value={choice.model ?? ''}
                options={options.data.models.map((model) => ({
                  value: model,
                  label:
                    model === options.data?.defaultModel ? t('{model} (newest)', { model }) : model,
                }))}
                onValueChange={(model) => pick({ model })}
                ariaLabel={t('Model')}
              />
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <AppSelect
                    value={choice.voice ?? ''}
                    options={options.data.voices.map((entry) => ({ value: entry, label: entry }))}
                    onValueChange={(entry) => pick({ voice: entry })}
                    ariaLabel={t('Voice')}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void preview()}
                  disabled={previewing}
                  className="flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-secondary hover:bg-state-hover hover:text-main disabled:opacity-50"
                >
                  {previewing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                  {t('Hear preview')}
                </button>
              </div>
              <p className="text-[12px] text-tertiary">
                {t(
                  'The preview is a short sentence in this voice, billed to your key and never stored.',
                )}
              </p>
            </>
          )}
        </>
      )}
    </div>
  )
}
