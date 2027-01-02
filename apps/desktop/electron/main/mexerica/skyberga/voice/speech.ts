// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga's spoken reply, with a voice of this Mac (`skyberga-voice`): no service and no cost.
// Whoever draws along with it follows `start`, which comes when the voice begins that part.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'

import { speakableText } from '../../../../../shared/mexerica/voice/speakable.ts'

import type { ChildProcess } from 'node:child_process'
import type { HeardOver } from './asr.ts'

/** Every part gets one `end` or one `cancelled`, even one that never got its `start`. */
export type SpeechEvent = {
  speechId: string
  part: number
  event: 'start' | 'end' | 'cancelled'
}

/** One sentence each, so what follows the voice knows where it is, and stopping is quick. */
export const partsOf = (answer: string, locale: string): string[] =>
  [...new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(speakableText(answer))]
    .map(({ segment }) => segment.trim())
    .filter(Boolean)

const isSpeechEvent = (v: unknown): v is 'start' | 'end' | 'cancelled' =>
  v === 'start' || v === 'end' || v === 'cancelled'

export function createSpeech(options: {
  executable: string
  platform?: NodeJS.Platform
  launch?: typeof spawn
  /** False while the person has the spoken reply turned off. */
  allowed?: () => boolean
  /** True while the person talks: nothing begins to be said over them. */
  theirs?: () => boolean
  /** The microphone is already open for the person, so talking over the voice may stop it. */
  hears?: () => boolean
}) {
  const listeners = new Set<(event: SpeechEvent) => void>()
  let child: ChildProcess | null = null
  let current: {
    id: string
    text: string
    begun: boolean
    count: number
    left: Set<number>
  } | null = null
  /** The voice program was told to listen during what is being said. */
  let listening = false
  let talkedOver = false
  let over: HeardOver | undefined

  const off = () =>
    (options.platform ?? process.platform) !== 'darwin' || options.allowed?.() === false

  const emit = (event: SpeechEvent) => {
    for (const listener of listeners) listener(event)
  }

  function cancelLeft() {
    const over = current

    current = null
    for (const part of over?.left ?? []) emit({ speechId: over!.id, part, event: 'cancelled' })
  }

  function hear(line: string) {
    let message: {
      type?: unknown
      speechId?: unknown
      part?: unknown
      since?: unknown
      sound?: unknown
    }

    try {
      message = JSON.parse(line) as typeof message
    } catch {
      return
    }
    const { type, speechId, part } = message

    if (!current || speechId !== current.id) return
    if (type === 'over') {
      talkedOver = true
      over =
        typeof message.since === 'number' && typeof message.sound === 'string'
          ? { sound: message.sound, since: message.since }
          : undefined
    }
    if (type === 'error' || type === 'over') return cancelLeft()
    if (!isSpeechEvent(type) || typeof part !== 'number' || !current.left.has(part)) return
    if (type === 'start') current.begun = true
    else current.left.delete(part)
    if (!current.left.size) current = null
    emit({ speechId, part, event: type })
  }

  function open() {
    if (child) return child
    const proc = (options.launch ?? spawn)(options.executable, [], {
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const lost = () => {
      if (child !== proc) return
      child = null
      cancelLeft()
    }

    child = proc
    createInterface({ input: proc.stdout! }).on('line', (line) => {
      if (child === proc) hear(line)
    })
    proc.stdin?.on('error', lost)
    proc.once('error', lost)
    proc.once('exit', lost)

    return proc
  }

  const tell = (message: object) => open().stdin?.write(JSON.stringify(message) + '\n')

  function stop() {
    if (!current) return
    if (child) tell({ op: 'stop' })
    cancelLeft()
  }

  return {
    onEvent(listener: (event: SpeechEvent) => void) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    /** Turned off, or a system with no voice for it. */
    off,
    /** Its voice is out, and not only asked for. */
    speaking: () => current?.begun ?? false,
    /** What is being said, whole, or null in silence. */
    saying: () => current?.text ?? null,
    /** Somebody talking over it ended the last speech. It may not be the person. */
    talkedOver: () => talkedOver,
    /** What they said over it, to be heard once. */
    takeOver() {
      const taken = over

      over = undefined

      return taken
    },
    /** The microphone may have closed: the voice stops listening with it, and goes on talking. */
    turned() {
      if (!current || !listening || options.hears?.()) return
      listening = false
      tell({ op: 'deaf' })
    },
    /** Says the parts in order, over whatever was being said. Null when it is off. */
    say(parts: readonly string[], locale: string): string | null {
      talkedOver = false
      if (off() || options.theirs?.() || !parts.length) return null
      stop()
      const id = randomUUID()

      listening = options.hears?.() ?? false
      tell({ op: 'say', speechId: id, locale, parts, listen: listening })
      current = {
        id,
        text: parts.join(' '),
        begun: false,
        count: parts.length,
        left: new Set(parts.keys()),
      }

      return id
    },
    /** Goes on with a speech not yet over, with no gap. False when it is over or was cut. */
    more(id: string, parts: readonly string[]): boolean {
      if (current?.id !== id) return false
      const from = current.count

      for (const at of parts.keys()) current.left.add(from + at)
      current.count += parts.length
      current.text += ` ${parts.join(' ')}`
      tell({ op: 'more', speechId: id, from, parts })

      return true
    },
    /** Gets the voice ready while the person still talks, so the first word does not wait for it. */
    warm(locale: string) {
      if (!off()) tell({ op: 'warm', locale })
    },
    stop,
    dispose() {
      stop()
      const proc = child

      child = null
      proc?.kill()
    },
  }
}

export type Speech = ReturnType<typeof createSpeech>
