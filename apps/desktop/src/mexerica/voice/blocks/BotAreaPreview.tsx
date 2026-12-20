import { Play, Square } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { locale, LOCALES, t, textInLocale } from '../../../i18n'
import { previewPlayer } from '../preview-player'
import { exclusivePreview, stopVoiceSample, VOICE_SAMPLE_ID } from '../preview-turn'
import { onReadingChange, readAloud, readingId } from '../read-aloud'

import type { Live, ReadAloud } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { Locale } from '../../../i18n'
import type { ReactNode } from 'react'

type Preview =
  { kind: 'readAloud'; choice: ReadAloud['choice'] } | { kind: 'live'; choice: Live['choice'] }

const languages = LOCALES.map(({ code, name }) => ({ value: code, label: name }))
const readSentence =
  "Hi, I'm Mexerica! I'm here to help you organize your day and bring your ideas to life."
const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

const sampleWave = [
  17, 33, 21, 11, 3, 23, 22, 23, 16, 12, 21, 19, 13, 3, 10, 9, 3, 3, 3, 3, 3, 14, 5, 16, 31, 6, 3,
  17, 6, 18, 21, 18, 13, 12, 27, 26, 12, 13, 10, 3, 22, 23, 14, 18, 18, 16, 14, 23, 15, 13, 7, 12,
  15, 20, 12, 10, 3, 8, 18, 22, 20, 5, 3, 18, 11, 15, 15, 19, 17, 11, 7, 4, 13, 3, 12, 9, 5, 3,
]
  .map((height, index) => `M${index * 6 + 3} ${(36 - height) / 2}v${height}`)
  .join('')

export function useBotAreaPreview({ kind, choice }: Preview, portrait: ReactNode) {
  const [language, setLanguage] = useState<Locale>(locale)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState<{ elapsed: number; duration: number }>()
  const [sentence, setSentence] = useState<{ language: Locale; text: string }>()
  const [player] = useState(previewPlayer)
  const idRef = useRef<string | null>(null)
  const exclusive = useRef<ReturnType<typeof exclusivePreview> | undefined>(undefined)
  const local = choice?.provider === 'device'
  const hasChoice = Boolean(choice)
  const settingsStamp = JSON.stringify(choice)
  const localPlaying =
    useSyncExternalStore(onReadingChange, readingId, () => null) === VOICE_SAMPLE_ID
  const active = local ? localPlaying : playing
  const progress = active ? position : undefined

  useEffect(() => {
    if (!hasChoice) return
    let current = true

    void textInLocale(readSentence, language).then((text) => {
      if (current) setSentence({ language, text })
    })

    return () => {
      current = false
    }
  }, [language, hasChoice])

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

      void stop.catch(() => {})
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
    if (!choice) return
    if (local) {
      if (localPlaying) {
        stopVoiceSample()

        return
      }
      const turn = exclusive.current
      const sample = await textInLocale(readSentence, language)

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
    setPosition(undefined)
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
      await player.play(
        sample.audio,
        sample.type,
        () => {
          if (idRef.current !== id) return
          idRef.current = null
          setPlaying(false)
        },
        setPosition,
      )
    } catch (error) {
      if (idRef.current !== id) return
      idRef.current = null
      setPlaying(false)
      throw error
    }
  }
  const action = active ? t('Stop preview') : t('Hear preview')
  const onPlay = () =>
    void play().catch((error: unknown) =>
      toast.apiError(t('Could not play the preview'), error, {
        fallback: t('Something went wrong'),
      }),
    )
  const icon = active ? (
    <Square aria-hidden className="size-4" />
  ) : (
    <Play aria-hidden className="size-4" />
  )

  return {
    button: choice ? (
      <Button size="sm" variant="secondary" onClick={onPlay}>
        {icon}
        {action}
      </Button>
    ) : null,
    card: choice ? (
      <div className="flex items-center gap-3 rounded-xl bg-surface-muted p-4 @[420px]:gap-4 @[540px]:px-5">
        <div className="hidden @[420px]:block">{portrait}</div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-primary">{t('Voice preview')}</h3>
            <AppSelect
              size="sm"
              className="max-w-full"
              ariaLabel={t('Preview language')}
              options={languages}
              value={language}
              onValueChange={(value) => {
                const next = LOCALES.find(({ code }) => code === value)

                if (next) setLanguage(next.code)
              }}
            />
          </div>
          <p
            className="text-[15px] leading-snug text-primary"
            lang={sentence?.language === language ? language : undefined}
          >
            {sentence?.language === language
              ? `“${sentence.text}”`
              : t('Hear a short sentence in the selected voice.')}
          </p>
          <div className="flex min-h-9 items-center gap-3">
            <Button
              className="size-9 shrink-0 rounded-full p-0"
              aria-label={action}
              title={action}
              onClick={onPlay}
            >
              {icon}
            </Button>
            {progress ? (
              <>
                <input
                  type="range"
                  min={0}
                  max={progress.duration}
                  step="any"
                  value={progress.elapsed}
                  onChange={(event) => player.seek(Number(event.currentTarget.value))}
                  aria-label={t('Preview position')}
                  aria-valuetext={`${time(progress.elapsed)} / ${time(progress.duration)}`}
                  className="h-6 min-w-0 flex-1 accent-action-primary"
                />
                <output className="shrink-0 text-[12px] tabular-nums text-secondary" aria-hidden>
                  {time(progress.elapsed)} / {time(progress.duration)}
                </output>
              </>
            ) : (
              <svg
                aria-hidden
                viewBox="0 0 468 36"
                preserveAspectRatio="none"
                className="h-8 min-w-0 flex-1 text-tertiary opacity-60"
              >
                <path d={sampleWave} stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            )}
          </div>
          <p className="text-[12px] leading-snug text-secondary">
            {local
              ? t('The preview uses a voice installed on this computer.')
              : t(
                  'The preview is a short sentence in this voice, billed to your key and never stored.',
                )}
          </p>
        </div>
      </div>
    ) : null,
  }
}
