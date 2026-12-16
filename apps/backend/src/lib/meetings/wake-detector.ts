import { normalizeTranscriptText } from '@/mexerica/transcript-human-guard'

/** Minimum gap between voice-triggered wakes for the same meeting bot (anti-spam / cost guard). */
export const DEFAULT_WAKE_COOLDOWN_MS = 15_000

const VOCATIVE_PREFIXES = new Set([
  'ei',
  'oi',
  'ola',
  'fala',
  'hey',
  'hi',
  'ok',
  'okay',
  'yo',
  'alô',
  'alo',
  'escuta',
  'por',
  'favor',
  'please',
])

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 3
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)

  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!

    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const saved = prev[j]!
      const cost = a[i - 1] === b[j - 1] ? 0 : 1

      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + cost)
      diag = saved
    }
  }

  return prev[b.length]!
}

function tokenMatchesCandidate(token: string, candidate: string): boolean {
  if (token === candidate) return true
  // Allow 1-character STT typo only for longer names (>= 5 chars) to prevent false wakes on short words.
  if (candidate.length >= 5 && token.length >= 4 && levenshtein(token, candidate) <= 1) return true

  return false
}

/**
 * True when a spoken transcript utterance explicitly addresses the bot by name (or close STT
 * spelling for >= 5-char names), e.g. "Ei Mexerica, qual o resumo?", "Ada, pode conferir?",
 * "What do you think, Ada?". Avoids waking on ordinary conversation or substring coincidences.
 */
export function isBotWakeUtterance(
  text: string,
  botName: string,
  aliases: readonly string[] = [],
): boolean {
  const normalized = normalizeTranscriptText(text)

  if (!normalized) return false
  const rawCandidates = [botName, ...aliases]
    .flatMap((entry) => {
      const full = normalizeTranscriptText(entry)
      const firstWord = full.split(/\s+/u)[0] ?? ''

      return firstWord && firstWord !== full ? [full, firstWord] : [full]
    })
    .filter((name) => name.length >= 2)
  const candidates = [...new Set(rawCandidates)]

  if (candidates.length === 0) return false

  // Multi-word exact bot name anywhere with word boundaries.
  for (const candidate of candidates) {
    if (!candidate.includes(' ')) continue
    const escaped = candidate.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')

    if (new RegExp(`(^|[@\\s])${escaped}([,:\\s!?]|$)`, 'u').test(normalized)) return true
  }

  const singleWordCandidates = candidates.filter((c) => !c.includes(' '))
  const tokens = normalized
    .replaceAll(/[^\p{L}\p{N}@\s]/gu, ' ')
    .split(/\s+/u)
    .filter(Boolean)

  if (tokens.length === 0) return false

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i]!
    const hasAt = raw.startsWith('@')
    const token = hasAt ? raw.slice(1) : raw

    if (!token) continue
    const matched = singleWordCandidates.some((candidate) =>
      tokenMatchesCandidate(token, candidate),
    )

    if (!matched) continue
    // Accept: explicit @mention, opening address (tokens 0..2 or after vocative), or closing address (last token).
    const prev = i > 0 ? tokens[i - 1] : undefined
    const atStart = i === 0 || (i <= 2 && prev !== undefined && VOCATIVE_PREFIXES.has(prev))
    const atEnd = i === tokens.length - 1

    if (hasAt || atStart || atEnd) return true
  }

  return false
}

type WakeState = {
  inFlight: boolean
  lastWakeAt: number
  suppressUntilMs: number
}

/**
 * Per-bot in-memory guard enforcing 1-at-a-time speech wakes, minimum cooldown between wakes,
 * and echo suppression windows during bot audio playback (used by MEP-832).
 */
export class SpeechWakeLimiter {
  private readonly bots = new Map<string, WakeState>()

  constructor(private readonly cooldownMs = DEFAULT_WAKE_COOLDOWN_MS) {}

  tryAcquire(botId: string, now = Date.now()): boolean {
    const state = this.bots.get(botId) ?? { inFlight: false, lastWakeAt: 0, suppressUntilMs: 0 }

    if (state.inFlight) return false
    if (now < state.suppressUntilMs) return false
    if (state.lastWakeAt > 0 && now - state.lastWakeAt < this.cooldownMs) return false

    state.inFlight = true
    state.lastWakeAt = now
    this.bots.set(botId, state)

    return true
  }

  release(botId: string): void {
    const state = this.bots.get(botId)

    if (state) state.inFlight = false
  }

  suppressPlayback(botId: string, durationMs: number, now = Date.now()): void {
    const state = this.bots.get(botId) ?? { inFlight: false, lastWakeAt: 0, suppressUntilMs: 0 }

    state.suppressUntilMs = Math.max(state.suppressUntilMs, now + Math.max(0, durationMs))
    this.bots.set(botId, state)
  }

  isSuppressed(botId: string, now = Date.now()): boolean {
    const state = this.bots.get(botId)

    return Boolean(state && now < state.suppressUntilMs)
  }

  clear(botId: string): void {
    this.bots.delete(botId)
  }
}

export const speechWakeLimiter = new SpeechWakeLimiter()
