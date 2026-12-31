import { useState } from 'react'

import { availableVoiceKeyProviders } from '../contract'
import {
  useTranscriptionCapabilities,
  useTranscriptionKeysQuery,
  useVoiceKeysQuery,
} from '../use-voice'

import type { VoiceCapabilities } from '../contract'
import type { VoiceKeyTestResult } from '../key-test'
import type { TranscriptionProvider } from '../transcription'

function useTestFeedback() {
  const [results, setResults] = useState<Partial<Record<string, VoiceKeyTestResult | null>>>({})

  return (provider: string) => ({
    result: results[provider] ?? null,
    setResult: (result: VoiceKeyTestResult | null) =>
      setResults((current) => ({ ...current, [provider]: result })),
  })
}

/** The services that take a voice key here, with what the person saved for each. */
export function useVoiceAccounts(userId: string, voice: VoiceCapabilities) {
  const voiceProviders = availableVoiceKeyProviders(voice)
  const query = useVoiceKeysQuery(userId, voiceProviders.length > 0)
  const transcription = useTranscriptionCapabilities(userId)
  const transcriptionKeys = useTranscriptionKeysQuery(userId, true)
  const deepgramKey = transcriptionKeys.data?.find((key) => key.provider === 'deepgram')
  const deepgramDictates = Boolean(
    voice.dictation?.providers.includes('deepgram') ||
    voice.modelCatalog?.stt.some((entry) => entry.provider === 'deepgram'),
  )
  const deepgramTranscribes = Boolean(transcription?.choice?.providers.includes('deepgram'))
  const mamute = Boolean(transcription?.personalKey)
  const deepgram = deepgramDictates || deepgramTranscribes || (mamute && Boolean(deepgramKey))
  const transcriptionProviders: TranscriptionProvider[] = []

  if (mamute) transcriptionProviders.push('mamute')
  if (deepgram || voice.modelCatalog?.tts.some((entry) => entry.provider === 'deepgram'))
    transcriptionProviders.push('deepgram')

  const retiredTranscriptionKeys =
    transcriptionKeys.data?.filter((key) => !transcriptionProviders.includes(key.provider)) ?? []

  // Kept here, so folding the list or closing its dialog does not lose a test's answer.
  const testFeedback = useTestFeedback()

  return {
    testFeedback,
    voiceProviders,
    query,
    transcriptionKeys,
    transcriptionProviders,
    retiredTranscriptionKeys,
    deepgramDictates,
    deepgramTranscribes,
  }
}
