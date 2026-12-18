import { parseAtlasError } from '../../api/errors.ts'
import { locale } from '../../i18n/index.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract'
import type { SpeechChoice } from './speech-voices'

/** Who reads replies aloud on this computer: its own voice, or a provider with the person's key. */
export type ReadAloudVoice = 'device' | VoiceProvider

const KEY = 'mexerica.voice.readAloud'

/** One request carries at most this much; the server refuses more. */
export const READ_ALOUD_CHUNK = 3800

/** Saved per account, so a paid voice one person picked is never used for another. */
export function savedReadAloudVoice(userId: string): ReadAloudVoice {
  const saved =
    typeof localStorage === 'undefined' || !userId ? null : localStorage.getItem(`${KEY}.${userId}`)

  return saved === 'openai' || saved === 'google' || saved === 'xai' ? saved : 'device'
}

export function saveReadAloudVoice(userId: string, voice: ReadAloudVoice) {
  if (userId) localStorage.setItem(`${KEY}.${userId}`, voice)
}

/** A voice that speaks on this computer, never one that sends the text to a network service. */
export function localVoice<
  V extends Pick<SpeechSynthesisVoice, 'lang' | 'localService' | 'default'> & { name?: string },
>(voices: V[], lang: string, named?: string): V | null {
  const local = voices.filter((voice) => voice.localService)
  const base = lang.split('-')[0]?.toLowerCase() ?? ''

  return (
    (named ? local.find((voice) => voice.name === named) : undefined) ??
    local.find((voice) => voice.lang.toLowerCase() === lang.toLowerCase()) ??
    local.find((voice) => voice.lang.toLowerCase().split('-')[0] === base) ??
    local.find((voice) => voice.default) ??
    local[0] ??
    null
  )
}

/**
 * The voice actually used: a provider only while the server reads with it and the person's key
 * for it works. Otherwise the computer's own voice, never a paid provider nobody picked.
 */
export function readAloudVoice(
  chosen: ReadAloudVoice,
  voice: VoiceCapabilities | null,
  keys: VoiceKey[] | undefined,
): ReadAloudVoice {
  if (chosen === 'device' || !voice?.tts.includes(chosen)) return 'device'

  return keys?.some((key) => key.provider === chosen && key.status === 'ok') ? chosen : 'device'
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/u

/** A fenced block, from its opening line to the matching closing line or the end of the text, becomes one empty line. */
function withoutFencedCode(text: string): string {
  const lines = text.split('\n')
  const kept: string[] = []
  let marker: string | null = null

  lines.forEach((line, index) => {
    if (marker === null) {
      const open = index < lines.length - 1 ? FENCE_OPEN.exec(line) : null

      if (open) {
        marker = open[1]
        kept.push('')
      } else {
        kept.push(line)
      }

      return
    }
    const rest = line.replace(/^ {0,3}/u, '')

    if (rest.startsWith(marker) && /^[`~]*[ \t]*$/u.test(rest.slice(marker.length))) marker = null
  })

  return kept.join('\n')
}

/** Markdown reduced to what is worth hearing: no code blocks, links read by their text. */
export function speakableText(markdown: string): string {
  return withoutFencedCode(markdown.replace(/^(?: {0,3}> ?)+/gmu, ''))
    .replace(/(^|\n[ \t]*\n)(?:(?: {4}|\t)[^\n]*(?:\n|$))+/gu, '$1')
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/`([^`]*)`/gu, '$1')
    .replace(/!\[[^\]\n]{0,300}\]\([^)\s]{0,2000}\)/gu, ' ')
    .replace(/\[([^\]\n]{0,300})\]\([^)\s]{0,2000}\)/gu, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gmu, '')
    .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/gu, '$1')
    .replace(/\|/gu, ' ')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\n{2,}/gu, '\n')
    .trim()
}

/** Splits text at sentence ends so each part fits one request. */
export function speechChunks(text: string, size = READ_ALOUD_CHUNK): string[] {
  const parts: string[] = []
  let rest = text

  while (rest.length > size) {
    const window = rest.slice(0, size)
    const cut = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('\n'),
      window.lastIndexOf('? '),
      window.lastIndexOf('! '),
    )
    const high = window.charCodeAt(size - 1)
    const end = cut > size / 2 ? cut + 1 : high >= 0xd800 && high <= 0xdbff ? size - 1 : size

    parts.push(rest.slice(0, end).trim())
    rest = rest.slice(end)
  }
  if (rest.trim()) parts.push(rest.trim())

  return parts
}

/** The voices the system lists; Chromium fills the list a moment after start. */
async function installedVoices(): Promise<SpeechSynthesisVoice[]> {
  const now = window.speechSynthesis.getVoices()

  if (now.length) return now

  return new Promise((resolve) => {
    const done = () => resolve(window.speechSynthesis.getVoices())

    window.speechSynthesis.addEventListener('voiceschanged', done, { once: true })
    setTimeout(done, 1000)
  })
}

type Playback = { id: string; stop: () => void }
let current: Playback | null = null
const listeners = new Set<() => void>()

const changed = () => {
  for (const listener of listeners) listener()
}

/** Which reply is being read, so only its button shows "stop". */
export function readingId(): string | null {
  return current?.id ?? null
}

export function onReadingChange(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** This computer has no voice of its own; a network one is never used instead. */
export class NoLocalVoice extends Error {
  constructor() {
    super('This computer has no voice of its own installed')
  }
}

let listening = false

/** Another window starting to read stops this one, so two voices never talk at once. */
function listenForOtherWindows() {
  if (listening) return
  listening = true
  window.api.onMexericaStopReading(stopReading)
}

export function stopReading() {
  current?.stop()
  current = null
  changed()
}

/**
 * Reads text aloud, stopping whatever was being read. Resolves when it ends or is stopped. A
 * choice reads with that model and voice instead of the saved one, as the preview does. A reply
 * whose provider the server stopped reading with, as OpenAI from 6 January 2027, goes on with this
 * computer's voice from the part it refused, and `withdrawn` lets the caller fetch the new offer.
 * A Bot's own computer voice is asked for by name, and falls back to the usual one when missing.
 */
export async function readAloud(
  id: string,
  text: string,
  voice: ReadAloudVoice,
  choice?: SpeechChoice,
  withdrawn?: () => void,
  deviceVoice?: string,
): Promise<void> {
  const speakable = speakableText(text)
  let reader = voice

  // Nothing to hear leaves whatever is playing alone.
  if (!speakable) return
  stopReading()
  const state: { stopped: boolean; audio: HTMLAudioElement | null; request: string | null } = {
    stopped: false,
    audio: null,
    request: null,
  }
  const playback: Playback = {
    id,
    stop: () => {
      state.stopped = true
      if (state.request) void window.api.mexericaStopSpeaking(state.request).catch(() => undefined)
      state.audio?.pause()
      if (reader === 'device') window.speechSynthesis.cancel()
    },
  }

  current = playback
  changed()
  listenForOtherWindows()
  void window.api.mexericaReadingStarted().catch(() => undefined)
  try {
    const chunks = speechChunks(speakable)

    for (let part = 0; part < chunks.length; part++) {
      const chunk = chunks[part]

      if (state.stopped) return
      if (reader === 'device') {
        const lang = locale === 'en' ? 'en-US' : locale
        const own = localVoice(await installedVoices(), lang, deviceVoice)

        if (state.stopped) return
        if (!own) throw new NoLocalVoice()
        await new Promise<void>((resolve, reject) => {
          const utterance = new SpeechSynthesisUtterance(chunk)

          utterance.voice = own
          utterance.lang = own.lang
          utterance.onend = () => resolve()
          utterance.onerror = (event) => {
            if (state.stopped) resolve()
            // Interrupted from outside: the whole reading ends, only onend moves to the next part.
            else if (event.error === 'interrupted' || event.error === 'canceled') {
              playback.stop()
              resolve()
            } else reject(new Error('speech failed'))
          }
          window.speechSynthesis.speak(utterance)
        })
        continue
      }
      const request = crypto.randomUUID()

      state.request = request
      let spoken: Awaited<ReturnType<typeof window.api.mexericaSpeak>>

      try {
        spoken = await window.api.mexericaSpeak(request, reader, chunk, choice)
      } catch (error) {
        if (state.stopped) return
        if (choice || parseAtlasError(error).code !== 'not_found') throw error
        reader = 'device'
        withdrawn?.()
        part--
        continue
      } finally {
        state.request = null
      }
      if (state.stopped) return
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(spoken.audio)], { type: spoken.type }),
      )
      const audio = new Audio(url)

      state.audio = audio
      try {
        await new Promise<void>((resolve, reject) => {
          // Only the end moves on: a pause from outside never asks for, and pays for, the next part.
          audio.onended = () => resolve()
          audio.onpause = () => {
            // A part that finishes pauses first, then ends; only a pause from outside stops.
            if (audio.ended) return
            if (!state.stopped) playback.stop()
            resolve()
          }
          audio.onerror = () => reject(new Error('audio playback failed'))
          void audio.play().catch(reject)
        })
      } finally {
        URL.revokeObjectURL(url)
      }
    }
  } finally {
    if (current === playback) {
      current = null
      changed()
    }
  }
}
