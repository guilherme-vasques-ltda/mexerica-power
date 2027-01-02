// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Text-based wake-word gate over local ASR transcripts (not acoustic KWS).
// Discards utterances heard before the configured wake word and debounces repeated triggers.
import { isHush } from './hush.ts'
import { VOICE_LIMITS } from '../../../../../../../packages/skyberga/src/quick.ts'

/** Longer than any request the recognizer lets through, counting the time it takes to close one. */
const REQUEST_MS = 20_000

export type WakeGateResult =
  | { allowed: false; error: 'voice_wake_required'; stripped: '' }
  | { allowed: true; armedOnly: boolean; stripped: string }

const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const GREETINGS = ['ei', 'oi', 'ola', 'hey', 'hi', 'ok', 'okay'] as const

/** How many letters differ between two words, counting each one added, dropped or changed. */
export function lettersApart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)

  for (const [i, letter] of Array.from(a).entries()) {
    const next = [i + 1]

    for (const [j, other] of Array.from(b).entries())
      next.push(Math.min(next[j]! + 1, row[j + 1]! + 1, row[j]! + (letter === other ? 0 : 1)))
    row = next
  }

  return row[b.length]!
}

/**
 * The recognizer has never seen a made-up name, and writes it as it sounds: "sky berga",
 * "Skyberg". A long wake word is matched by up to two letters apart, over at most two words.
 */
function stripHeardAs(candidate: string, wakeFolded: string) {
  const none = { matched: false, stripped: '' }

  if (wakeFolded.length < 7 || wakeFolded.includes(' ')) return none
  const words = candidate.split(/\s+/)

  for (const count of [2, 1]) {
    if (words.length < count) continue
    const heard = fold(words.slice(0, count).join('')).replace(/[^\p{L}\p{N}]/gu, '')

    if (heard.startsWith(wakeFolded.slice(0, 1)) && lettersApart(heard, wakeFolded) <= 2)
      return { matched: true, stripped: words.slice(count).join(' ').trim() }
  }

  return none
}

const FAMILY = ['skyberga', 'berga']
/** "Ei Berga", "Hey Berga" and "Berga", together or apart, as the recognizer writes them. */
const CALLED = /^(?:e|ei|ele|eai|hei|hey|rei|re|oi|ola|ok|okay|hay)?bergas?$/
/** Close spellings only count after a greeting: some are words of their own. */
const MISHEARD = /^(?:ei|hei|hey|rei|oi)(?:berg|bega|bh|perga|verga)$/

function stripCalled(text: string) {
  const words = text.trim().split(/\s+/)

  for (const count of [3, 2, 1]) {
    if (words.length < count) continue
    const heard = fold(words.slice(0, count).join('')).replace(/[^\p{L}\p{N}]/gu, '')

    if (CALLED.test(heard) || MISHEARD.test(heard))
      return { matched: true, stripped: words.slice(count).join(' ') }
  }

  return { matched: false, stripped: '' }
}

function stripWakePrefix(text: string, wakeFolded: string): { matched: boolean; stripped: string } {
  if (FAMILY.includes(wakeFolded)) {
    const called = stripCalled(text)

    if (called.matched) return called
    wakeFolded = 'skyberga'
  }
  const trimmed = text.trim()
  const folded = fold(trimmed)

  if (!folded) return { matched: false, stripped: '' }

  let candidate = trimmed
  let candidateFolded = folded

  for (const greeting of GREETINGS) {
    if (candidateFolded.startsWith(`${greeting} `) || candidateFolded.startsWith(`${greeting},`)) {
      candidate = candidate.slice(greeting.length)
      while (candidate.startsWith(' ') || candidate.startsWith(',')) candidate = candidate.slice(1)
      candidateFolded = fold(candidate)
      break
    }
  }

  if (candidateFolded === wakeFolded) {
    return { matched: true, stripped: '' }
  }
  const hasBoundary =
    candidateFolded.startsWith(`${wakeFolded} `) ||
    candidateFolded.startsWith(`${wakeFolded},`) ||
    candidateFolded.startsWith(`${wakeFolded}:`)

  if (!hasBoundary) return stripHeardAs(candidate, wakeFolded)
  let rest = candidate.slice(wakeFolded.length)

  while (rest.startsWith(' ') || rest.startsWith(',') || rest.startsWith(':')) {
    rest = rest.slice(1)
  }

  return { matched: true, stripped: rest.trim() }
}

export function createWakeWordGate(
  options: {
    wakeWord?: string
    debounceMs?: number
    armWindowMs?: number
    now?: () => number
    /** The wake word was said alone, and no request began in time. */
    onMissed?: () => void
    /** Whether these words are taken now without the wake word. */
    alone?: (text: string) => boolean
  } = {},
) {
  const now = options.now ?? (() => performance.now())
  const debounceMs = Math.max(0, options.debounceMs ?? VOICE_LIMITS.wakeDebounceMs)
  const armWindowMs = Math.max(debounceMs, options.armWindowMs ?? 6000)
  let wakeFolded = fold(options.wakeWord || 'skyberga') || 'skyberga'
  let armedUntil = -Infinity
  let lastTriggerAt = -Infinity
  let missed: ReturnType<typeof setTimeout> | undefined
  /** After an answer, the person may go on without the name. */
  let following = false
  let begun = false
  /** Since the name, a short voice was heard that nobody wrote: the request may be missing its "no". */
  let doubted = false

  function disarm() {
    clearTimeout(missed)
    missed = undefined
    following = false
    begun = false
    doubted = false
    armedUntil = -Infinity
  }
  function arm(t: number) {
    disarm()
    armedUntil = t + armWindowMs
    missed = setTimeout(() => {
      disarm()
      options.onMissed?.()
    }, armWindowMs)
    missed.unref?.()
  }

  return {
    setWakeWord(next: string) {
      const normalized = fold(next)

      if (normalized.length >= 2) wakeFolded = normalized
    },
    /** What is being asked so far, without changing anything. Null when nobody called. */
    peek(text: string): string | null {
      const hit = stripWakePrefix(text, wakeFolded)

      if (hit.matched) return hit.stripped

      return now() <= armedUntil || options.alone?.(text) ? text.trim() : null
    },
    /** Until when words count without the name, or null. */
    until: () => (now() <= armedUntil ? armedUntil : null),
    /** Called by its name alone: the request is still to come. */
    named: () => now() <= armedUntil && !following,
    isArmed() {
      return now() <= armedUntil
    },
    /** Takes what comes next without the name, for this long. Silence here is not a missed request. */
    follow(ms: number) {
      disarm()
      following = true
      armedUntil = now() + ms
    },
    /** Words began to come: a request that starts in time may take as long as it needs. */
    begin() {
      if (now() > armedUntil || (!missed && !following)) return
      const [goesOn, inDoubt] = [following, doubted]

      if (goesOn && begun) return
      disarm()
      following = goesOn
      doubted = inDoubt
      begun = true
      armedUntil = now() + REQUEST_MS
    },
    doubted: () => now() <= armedUntil && doubted,
    doubt(next: boolean) {
      doubted = next && now() <= armedUntil
    },
    reset() {
      disarm()
      lastTriggerAt = -Infinity
    },
    check(text: string, isFinal: boolean): WakeGateResult {
      const t = now()
      const hit = stripWakePrefix(text, wakeFolded)

      if (hit.matched) {
        // Debounce duplicate bare wake hits inside the debounce window.
        if (!hit.stripped && t - lastTriggerAt < debounceMs) {
          return { allowed: true, armedOnly: true, stripped: '' }
        }
        lastTriggerAt = t
        if (!hit.stripped) {
          arm(t)

          return { allowed: true, armedOnly: true, stripped: '' }
        }
        if (isFinal) disarm()

        return { allowed: true, armedOnly: false, stripped: hit.stripped }
      }

      if (t <= armedUntil) {
        const cleaned = text.trim()

        if (following && isHush(cleaned)) {
          disarm()

          return { allowed: false, error: 'voice_wake_required', stripped: '' }
        }

        if (!cleaned) return { allowed: true, armedOnly: true, stripped: '' }
        if (isFinal) disarm()

        return { allowed: true, armedOnly: false, stripped: cleaned }
      }

      if (options.alone?.(text)) return { allowed: true, armedOnly: false, stripped: text.trim() }

      return { allowed: false, error: 'voice_wake_required', stripped: '' }
    },
  }
}

/** What the recognizer is told to expect. The name comes first: it is the one the helper is taught. */
export const hintsFor = ({
  wakeWord,
  words = [],
}: {
  wakeWord: string
  words?: readonly string[]
}) =>
  FAMILY.includes(fold(wakeWord))
    ? ['Skyberga', 'Berga', 'Ei Berga', 'Hey Berga', ...words]
    : [wakeWord.charAt(0).toUpperCase() + wakeWord.slice(1), ...words]
