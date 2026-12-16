import { MEETING_LOCALES } from './notice'
import {
  ADDRESS_SUFFIXES,
  levenshtein,
  NOSPACE_SCRIPT_CHAR,
  NOSPACE_VOCATIVE_PREFIXES,
  normalizeWakeText,
  readLeadingToken,
  readTrailingToken,
  SPACED_VOCATIVE_PREFIXES,
  trimLeadingSep,
  trimTrailingPunct,
  WORD_CHAR,
} from './wake-phrases'

export { normalizeWakeText } from './wake-phrases'

/** Minimum gap between voice-triggered wakes for the same meeting bot (anti-spam / cost guard). */
export const DEFAULT_WAKE_COOLDOWN_MS = 15_000

/**
 * All product locales supported by the wake detector (mirrors Mexerica's 10 shipped UI locales).
 * Detector coverage is distinct from STT provider coverage: Deepgram Nova-3 `multi` covers 9 of 10
 * (`en`, `pt-BR`, `es`, `fr`, `id`, `zh-CN`, `ja`, `ko`, `th`); `zh-TW` requires explicit
 * monolingual `language: 'zh-TW'` on `meeting_join`.
 */
export const WAKE_DETECTOR_LOCALES = MEETING_LOCALES

const LATIN_TOKEN = /^[a-z0-9]+$/

function tokenMatchesCandidate(token: string, candidate: string): boolean {
  if (token === candidate) return true
  // Allow 1-character STT typo only for longer same-script Latin names (>= 5 chars)
  // so attached CJK/Hangul particles (e.g. "Mexerica의", "Mexerica가", "Mexericaの") never false-wake.
  if (
    candidate.length >= 5 &&
    token.length >= 4 &&
    LATIN_TOKEN.test(candidate) &&
    LATIN_TOKEN.test(token) &&
    levenshtein(token, candidate) <= 1
  )
    return true

  return false
}

function stripOneVocative(input: string): string | null {
  const s = trimLeadingSep(input)

  for (const prefix of SPACED_VOCATIVE_PREFIXES) {
    if (s.length < prefix.length) continue
    if (s.slice(0, prefix.length).replaceAll(/[-']/g, ' ') !== prefix) continue
    const next = s[prefix.length]

    if (next === undefined || !WORD_CHAR.test(next)) return s.slice(prefix.length)
  }

  for (const prefix of NOSPACE_VOCATIVE_PREFIXES) {
    if (s.startsWith(prefix)) return s.slice(prefix.length)
  }

  return null
}

function stripAddressSuffixPrefix(after: string): { rest: string; stripped: boolean } {
  for (const suffix of ADDRESS_SUFFIXES) {
    if (after.startsWith(suffix)) return { rest: after.slice(suffix.length), stripped: true }
  }

  return { rest: after, stripped: false }
}

function isRightBoundary(after: string, allowNoSpaceContinuation: boolean): boolean {
  if (after === '') return true
  const first = after[0]!

  return !WORD_CHAR.test(first) || (allowNoSpaceContinuation && NOSPACE_SCRIPT_CHAR.test(first))
}

function matchesCandidateAtStart(
  input: string,
  candidates: readonly string[],
  singleWordCandidates: readonly string[],
  hadVocative: boolean,
): boolean {
  const s = trimLeadingSep(input)
  const hasAt = s.startsWith('@')
  const body = hasAt ? s.slice(1) : s

  if (!body) return false

  for (const candidate of candidates) {
    if (!body.startsWith(candidate)) continue
    const { rest, stripped } = stripAddressSuffixPrefix(body.slice(candidate.length))

    if (isRightBoundary(rest, hadVocative || stripped || hasAt)) return true
  }

  const firstToken = readLeadingToken(body)

  if (firstToken) {
    const { rest, stripped } = stripAddressSuffixPrefix(body.slice(firstToken.length))

    for (const candidate of singleWordCandidates) {
      if (
        tokenMatchesCandidate(firstToken, candidate) &&
        isRightBoundary(rest, hadVocative || stripped || hasAt)
      )
        return true
    }
  }

  return false
}

function matchesOpeningAddress(
  normalized: string,
  candidates: readonly string[],
  singleWordCandidates: readonly string[],
): boolean {
  if (matchesCandidateAtStart(normalized, candidates, singleWordCandidates, false)) return true

  let rest = normalized

  for (let step = 0; step < 2; step++) {
    const stripped = stripOneVocative(rest)

    if (stripped === null) break
    rest = stripped
    if (matchesCandidateAtStart(rest, candidates, singleWordCandidates, true)) return true
  }

  return false
}

function matchesClosingAddress(
  normalized: string,
  candidates: readonly string[],
  singleWordCandidates: readonly string[],
): boolean {
  let s = trimTrailingPunct(normalized)

  if (!s) return false

  for (const suffix of ADDRESS_SUFFIXES) {
    if (s.endsWith(suffix)) {
      s = s.slice(0, -suffix.length).trimEnd()
      break
    }
  }

  if (!s) return false

  for (const candidate of candidates) {
    if (!s.endsWith(candidate)) continue
    const prev = s[s.length - candidate.length - 1]

    if (prev === undefined || !WORD_CHAR.test(prev)) return true
  }

  const lastToken = readTrailingToken(s)

  if (lastToken) {
    const prev = s[s.length - lastToken.length - 1]

    if (prev === undefined || !WORD_CHAR.test(prev)) {
      return singleWordCandidates.some((candidate) => tokenMatchesCandidate(lastToken, candidate))
    }
  }

  return false
}

function matchesAtMention(
  normalized: string,
  candidates: readonly string[],
  singleWordCandidates: readonly string[],
): boolean {
  for (let idx = normalized.indexOf('@'); idx !== -1; idx = normalized.indexOf('@', idx + 1)) {
    const prev = normalized[idx - 1]

    if (prev !== undefined && WORD_CHAR.test(prev)) continue
    if (matchesCandidateAtStart(normalized.slice(idx), candidates, singleWordCandidates, true))
      return true
  }

  return false
}

/**
 * True when a spoken transcript utterance explicitly addresses the bot by name across any of
 * Mexerica's 10 shipped locales (`en`, `pt-BR`, `es`, `fr`, `id`, `zh-CN`, `zh-TW`, `ja`, `ko`, `th`),
 * tolerating 1-char STT mishearings for >= 5-char names while rejecting normal conversation and substrings.
 */
export function isBotWakeUtterance(
  text: string,
  botName: string,
  aliases: readonly string[] = [],
): boolean {
  const normalized = normalizeWakeText(text)

  if (!normalized) return false
  const rawCandidates = [botName, ...aliases]
    .flatMap((entry) => {
      const full = normalizeWakeText(entry)
      const firstWord = full.split(/\s+/u)[0] ?? ''

      return firstWord && firstWord !== full ? [full, firstWord] : [full]
    })
    .filter((name) => name.length >= 2)
  const candidates = [...new Set(rawCandidates)].sort((a, b) => b.length - a.length)

  if (candidates.length === 0) return false
  const singleWordCandidates = candidates.filter((c) => !c.includes(' '))

  return (
    matchesOpeningAddress(normalized, candidates, singleWordCandidates) ||
    matchesClosingAddress(normalized, candidates, singleWordCandidates) ||
    matchesAtMention(normalized, candidates, singleWordCandidates)
  )
}

type WakeState = { inFlight: boolean; lastWakeAt: number; suppressUntilMs: number }

/**
 * Per-bot in-memory guard enforcing 1-at-a-time speech wakes, minimum cooldown between wakes,
 * and echo suppression windows during bot audio playback (used by MEP-832).
 */
export class SpeechWakeLimiter {
  private readonly bots = new Map<string, WakeState>()

  constructor(private readonly cooldownMs = DEFAULT_WAKE_COOLDOWN_MS) {}

  tryAcquire(botId: string, now = Date.now()): boolean {
    const state = this.bots.get(botId) ?? { inFlight: false, lastWakeAt: 0, suppressUntilMs: 0 }

    if (state.inFlight || now < state.suppressUntilMs) return false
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
