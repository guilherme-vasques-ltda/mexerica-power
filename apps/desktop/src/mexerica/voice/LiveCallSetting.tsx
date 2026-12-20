import { useQuery } from '@tanstack/react-query'
import { Loader2, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { liveCallErrorText } from './live-call-errors'
import { GeminiBotCard } from './live-call/GeminiBot'
import { GeminiTermsCard } from './live-call/GeminiTerms'
import { previewPlayer } from './preview-player'
import { exclusivePreview } from './preview-turn'
import {
  liveCallKeyRevision,
  liveCallOptionsKey,
  liveCallProviders,
  pickedChoice,
  pickedSilence,
  saveLiveCallPicks,
  savedLiveCallPicks,
} from './realtime-contract'
import { SettingsRow } from './SettingsCard'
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
  if (provider === 'google')
    return (
      <div className="space-y-2">
        <GeminiTermsCard userId={userId} />
        <GeminiBotCard userId={userId} />
      </div>
    )

  return null
}

/**
 * Live calls with the engine, as rows of its card: model of the person's account, voice and its
 * preview, and the silence that ends a call. Nothing while the engine cannot call yet.
 */
export function LiveCallSetting({
  userId,
  voice,
  keys,
  engine,
  active = true,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  engine: VoiceProvider
  active?: boolean
}) {
  const [picks, setPicks] = useState<LiveCallPicks>(() => savedLiveCallPicks(userId))
  const [previewing, setPreviewing] = useState(false)
  const player = useRef<ReturnType<typeof previewPlayer> | null>(null)
  const request = useRef<string | null>(null)
  const turn = useRef<ReturnType<typeof exclusivePreview> | null>(null)
  const provider = liveCallProviders(voice, keys).includes(engine) ? engine : undefined

  useEffect(() => {
    if (!active) return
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
  }, [active])
  const options = useQuery(
    {
      queryKey: liveCallOptionsKey(voiceKey(userId), provider, liveCallKeyRevision(keys, provider)),
      queryFn: () => (provider ? window.api.mexericaLiveCallOptions(provider) : undefined),
      enabled: active && Boolean(provider),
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

  if (!provider) return null

  return (
    <>
      <div className="space-y-2 px-4 py-3">
        <div className="text-[12px] font-medium text-secondary">{t('Live call')}</div>
        <LiveCallProviderNote provider={provider} userId={userId} />
      </div>
      {options.isLoading && (
        <div className="px-4 py-3">
          <Loader2 className="h-4 w-4 animate-spin text-tertiary" />
        </div>
      )}
      {options.isError && (
        <p className="px-4 py-3 text-[12px] text-secondary">
          {t('Could not read the models of your key.')}{' '}
          <button type="button" className="underline" onClick={() => void options.refetch()}>
            {t('Try again')}
          </button>
        </p>
      )}
      {options.data && (
        <>
          <SettingsRow
            label={t('Model')}
            control={
              <AppSelect
                size="sm"
                className="w-52"
                value={choice.model ?? ''}
                options={options.data.models.map((model) => ({
                  value: model,
                  label:
                    model === options.data?.defaultModel ? t('{model} (newest)', { model }) : model,
                }))}
                onValueChange={(model) => pick({ model })}
                ariaLabel={t('Model')}
              />
            }
          />
          <SettingsRow
            label={t('Voice')}
            description={t(
              'The preview is a short sentence in this voice, billed to your key and never stored.',
            )}
            control={
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void preview()}
                  disabled={previewing}
                  aria-label={t('Hear preview')}
                  title={t('Hear preview')}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-secondary hover:bg-state-hover hover:text-main disabled:opacity-50"
                >
                  {previewing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <AppSelect
                  size="sm"
                  className="w-40"
                  value={choice.voice ?? ''}
                  options={options.data.voices.map((entry) => ({ value: entry, label: entry }))}
                  onValueChange={(entry) => pick({ voice: entry })}
                  ariaLabel={t('Voice')}
                />
              </div>
            }
          />
        </>
      )}
      {relay.silenceChoices.length > 0 && (
        <SettingsRow
          label={t('Silence before the call ends')}
          control={
            <AppSelect
              size="sm"
              className="w-52"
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
          }
        />
      )}
    </>
  )
}
