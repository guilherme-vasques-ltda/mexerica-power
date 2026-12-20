import { Play, Square } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { locale, LOCALES, t, textInLocale } from '../../../i18n'
import { previewPlayer } from '../preview-player'
import { exclusivePreview, stopVoiceSample, VOICE_SAMPLE_ID } from '../preview-turn'
import { onReadingChange, readAloud, readingId } from '../read-aloud'

import type { Locale } from '../../../i18n'
import type { Live, ReadAloud } from '../bot-voice-areas'

type Preview =
  | { kind: 'readAloud'; choice: NonNullable<ReadAloud['choice']> }
  | { kind: 'live'; choice: NonNullable<Live['choice']> }

const languages = LOCALES.map(({ code, name }) => ({ value: code, label: name }))

export function BotAreaPreview({ kind, choice }: Preview) {
  const [language, setLanguage] = useState<Locale>(locale)
  const [playing, setPlaying] = useState(false)
  const [player] = useState(previewPlayer)
  const idRef = useRef<string | null>(null)
  const exclusive = useRef<ReturnType<typeof exclusivePreview> | undefined>(undefined)
  const local = choice.provider === 'device'
  const settingsStamp = JSON.stringify(choice)
  const localPlaying =
    useSyncExternalStore(onReadingChange, readingId, () => null) === VOICE_SAMPLE_ID
  const active = local ? localPlaying : playing

  useEffect(() => {
    const stopCloud = () => {
      const id = idRef.current

      idRef.current = null
      player.stop()
      if (!id) return
      const stop =
        kind === 'live'
          ? window.api.mexericaStopLiveCallPreview(id)
          : window.api.mexericaStopSpeaking(id)

      void stop.catch(() => undefined)
      setPlaying(false)
    }
    const turn = exclusivePreview(stopCloud)

    exclusive.current = turn

    return () => {
      exclusive.current = undefined
      turn.close()
      stopCloud()
      if (local) stopVoiceSample()
    }
  }, [settingsStamp, kind, language, local, player])

  const play = async () => {
    if (local) {
      if (localPlaying) {
        stopVoiceSample()

        return
      }
      const turn = exclusive.current
      const sample = await textInLocale(
        "Hi, I'm Mexerica! I'm here to help you organize your day and bring your ideas to life.",
        language,
      )

      if (turn !== exclusive.current) return
      await readAloud(VOICE_SAMPLE_ID, sample, 'device', undefined, undefined, choice.voice, {
        language,
      })

      return
    }
    const last = idRef.current

    if (last) {
      idRef.current = null
      player.stop()
      setPlaying(false)
      await (kind === 'live'
        ? window.api.mexericaStopLiveCallPreview(last)
        : window.api.mexericaStopSpeaking(last))

      return
    }
    const id = crypto.randomUUID()

    exclusive.current?.start()
    idRef.current = id
    setPlaying(true)
    try {
      const sample =
        kind === 'live'
          ? await window.api.mexericaLiveCallPreview(
              id,
              choice.provider,
              choice.voice,
              language,
              choice.model,
              {
                tone: choice.tone,
                pace: choice.pace,
              },
            )
          : await window.api.mexericaReadVoicePreview(id, choice, language)

      if (idRef.current !== id) return
      await player.play(sample.audio, sample.type, () => {
        if (idRef.current !== id) return
        idRef.current = null
        setPlaying(false)
      })
    } catch (error) {
      if (idRef.current !== id) return
      idRef.current = null
      setPlaying(false)
      throw error
    }
  }
  const action = active ? t('Stop preview') : t('Hear preview')

  return (
    <div className="space-y-3 rounded-xl border border-line-control bg-surface-muted p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-primary">{t('Voice preview')}</h3>
        <AppSelect
          size="sm"
          ariaLabel={t('Preview language')}
          options={languages}
          value={language}
          onValueChange={(value) => {
            const next = LOCALES.find(({ code }) => code === value)

            if (next) setLanguage(next.code)
          }}
        />
      </div>
      <p className="text-[12px] text-secondary">
        {local
          ? t('The preview uses a voice installed on this computer.')
          : t(
              'The preview is a short sentence in this voice, billed to your key and never stored.',
            )}
      </p>
      <Button
        size="sm"
        variant="secondary"
        onClick={() =>
          void play().catch((error: unknown) =>
            toast.apiError(t('Could not play the preview'), error, {
              fallback: t('Something went wrong'),
            }),
          )
        }
      >
        {active ? (
          <Square aria-hidden className="size-4" />
        ) : (
          <Play aria-hidden className="size-4" />
        )}
        {action}
      </Button>
    </div>
  )
}
