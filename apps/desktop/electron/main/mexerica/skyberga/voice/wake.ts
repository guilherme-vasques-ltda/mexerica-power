// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Text-based wake-word gate over local ASR transcripts (not acoustic KWS).
// Discards utterances heard before the configured wake word and debounces repeated triggers.
import { VOICE_LIMITS } from '../../../../../../../packages/skyberga/src/quick.ts'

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

function stripWakePrefix(text: string, wakeFolded: string): { matched: boolean; stripped: string } {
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

  if (!hasBoundary) return { matched: false, stripped: '' }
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
  } = {},
) {
  const now = options.now ?? (() => performance.now())
  const debounceMs = Math.max(0, options.debounceMs ?? VOICE_LIMITS.wakeDebounceMs)
  const armWindowMs = Math.max(debounceMs, options.armWindowMs ?? 6000)
  let wakeFolded = fold(options.wakeWord || 'skyberga') || 'skyberga'
  let armedUntil = -Infinity
  let lastTriggerAt = -Infinity

  return {
    setWakeWord(next: string) {
      const normalized = fold(next)

      if (normalized.length >= 2) wakeFolded = normalized
    },
    isArmed() {
      return now() <= armedUntil
    },
    reset() {
      armedUntil = -Infinity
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
          armedUntil = t + armWindowMs

          return { allowed: true, armedOnly: true, stripped: '' }
        }
        if (isFinal) armedUntil = -Infinity

        return { allowed: true, armedOnly: false, stripped: hit.stripped }
      }

      if (t <= armedUntil) {
        const cleaned = text.trim()

        if (!cleaned) return { allowed: true, armedOnly: true, stripped: '' }
        if (isFinal) armedUntil = -Infinity

        return { allowed: true, armedOnly: false, stripped: cleaned }
      }

      return { allowed: false, error: 'voice_wake_required', stripped: '' }
    },
  }
}
