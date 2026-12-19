// The ElevenLabs calls behind a Bot's audio tools, with the maker's key. Only voices already in the
// account speak; nothing here creates, designs or clones a voice. The provider's own error text is
// never read or passed on, and the key goes only in its header.
import { AppError } from '@/lib/errors'

import { elevenLabsVoices } from '../account-voices'
import { declaredOver, providerRefusal, readCapped, synthesize } from '../speech'

import { AUDIO_OUTPUT_MAX_BYTES, AUDIO_TIMEOUT_MS } from './limits'

import type { AccountVoice } from '../account-voices'
import type { Upstream } from '../keys'
import type { SpeechChoice } from '../speech-voices'

const BASE = 'https://api.elevenlabs.io/v1'
const OUTPUT = 'mp3_44100_128'

const unreachable = () =>
  new AppError(502, 'voice_provider_unreachable', 'Could not reach the voice provider')
const tooLarge = () => new AppError(502, 'voice_audio_too_large', 'The audio was too large')

/** One call whose answer is the audio itself, read up to the limit. */
async function audioCall(url: string, init: RequestInit, upstream: Upstream): Promise<Uint8Array> {
  let response: Response

  try {
    response = await upstream(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(AUDIO_TIMEOUT_MS),
    })
  } catch {
    throw unreachable()
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw providerRefusal(response.status, 'elevenlabs')
  }
  if (!response.body) throw unreachable()
  if (declaredOver(response, AUDIO_OUTPUT_MAX_BYTES)) {
    await response.body.cancel().catch(() => undefined)
    throw tooLarge()
  }

  return readCapped(response.body, AUDIO_OUTPUT_MAX_BYTES)
}

/** A voice of the account, by its id or its name; the names are given back when none matches. */
export async function accountVoice(
  key: string,
  wanted: string,
  upstream: Upstream,
  list: typeof elevenLabsVoices = elevenLabsVoices,
): Promise<AccountVoice> {
  const voices = await list(key, upstream)
  const lower = wanted.trim().toLowerCase()
  const found = !lower
    ? voices[0]
    : (voices.find((voice) => voice.id === wanted.trim()) ??
      voices.find((voice) => voice.name.toLowerCase() === lower))

  if (found) return found
  const names = voices.map((voice) => voice.name).slice(0, 30)

  throw new AppError(
    422,
    'voice_voice_unavailable',
    names.length
      ? `This voice is not in the account. Voices: ${names.join(', ')}`
      : 'The account has no voices',
  )
}

export async function speak(
  key: string,
  text: string,
  choice: SpeechChoice,
  upstream: Upstream,
): Promise<Uint8Array> {
  const { body } = await synthesize(
    'elevenlabs',
    key,
    text,
    upstream,
    AbortSignal.timeout(AUDIO_TIMEOUT_MS),
    AUDIO_OUTPUT_MAX_BYTES,
    choice,
  )

  if (body instanceof Uint8Array) return body

  return readCapped(body, AUDIO_OUTPUT_MAX_BYTES)
}

export function soundEffect(
  key: string,
  input: { text: string; seconds?: number; loop?: boolean },
  upstream: Upstream,
): Promise<Uint8Array> {
  return audioCall(
    `${BASE}/sound-generation?output_format=${OUTPUT}`,
    {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: input.text,
        ...(input.seconds === undefined ? {} : { duration_seconds: input.seconds }),
        ...(input.loop ? { loop: true } : {}),
      }),
    },
    upstream,
  )
}

/** Takes the background noise out of a recording; the answer is the cleaned speech. */
export function cleanAudio(
  key: string,
  audio: { bytes: Uint8Array; contentType: string },
  upstream: Upstream,
): Promise<Uint8Array> {
  const form = new FormData()

  form.append('audio', new Blob([Buffer.from(audio.bytes)], { type: audio.contentType }), 'audio')

  return audioCall(
    `${BASE}/audio-isolation`,
    { method: 'POST', headers: { 'xi-api-key': key }, body: form },
    upstream,
  )
}
