// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga's spoken reply, with a voice of this Mac (`skyberga-voice`): no service and no cost.
// Whoever draws along with it follows `start`, which comes when the voice begins that part.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'

import { speakableText } from '../../../../../shared/mexerica/voice/speakable.ts'

import type { ChildProcess } from 'node:child_process'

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
}) {
  const listeners = new Set<(event: SpeechEvent) => void>()
  let child: ChildProcess | null = null
  let current: { id: string; text: string; begun: boolean; left: Set<number> } | null = null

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
    let message: { type?: unknown; speechId?: unknown; part?: unknown }

    try {
      message = JSON.parse(line) as typeof message
    } catch {
      return
    }
    const { type, speechId, part } = message

    if (!current || speechId !== current.id) return
    if (type === 'error') return cancelLeft()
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

  function stop() {
    if (!current) return
    child?.stdin?.write(JSON.stringify({ op: 'stop' }) + '\n')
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
    /** Says the parts in order, over whatever was being said. Null when it is off. */
    say(parts: readonly string[], locale: string): string | null {
      if (off() || !parts.length) return null
      stop()
      const id = randomUUID()
      const proc = open()

      current = { id, text: parts.join(' '), begun: false, left: new Set(parts.keys()) }
      proc.stdin?.write(JSON.stringify({ op: 'say', speechId: id, locale, parts }) + '\n')

      return id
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
