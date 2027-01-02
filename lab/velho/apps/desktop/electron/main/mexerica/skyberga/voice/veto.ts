// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whole-clause voice speech gate, negation/conditional veto, and correction reconciliation.
// Portions inspired by Valen voice-flow/incremental (Apache-2.0) and Steelman reply/plan (Apache-2.0);
// rewritten from scratch for Mexerica Skyberga Quick.
import { parseLocalVoiceControl } from './control.ts'

import type { LocalVoiceControlAction } from './control.ts'

export type VoiceVetoReason = 'question' | 'conditional_or_negation' | 'compound_or_punctuation'

export type VoiceGateDecision =
  | { kind: 'empty' }
  | { kind: 'local_control'; action: LocalVoiceControlAction }
  | { kind: 'correction'; strippedText: string; markers: readonly string[] }
  | { kind: 'vetoed'; reason: VoiceVetoReason }
  | { kind: 'direct'; text: string }

const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const CORRECTION_PREFIXES = [
  'na verdade',
  'melhor',
  'esquece',
  'nao era isso',
  'espera ai',
  'desculpa',
  'e o outro botao',
  'e o outro',
  'actually',
  'i mean',
  'no wait',
  'wait no',
  'never mind',
  'nevermind',
  'sorry',
  'the other button',
  'the other one',
] as const

const CORRECTION_SUFFIXES = [
  'na verdade',
  'esquece',
  'nao era isso',
  'e o outro botao',
  'e o outro',
  'actually',
  'i mean',
  'never mind',
  'nevermind',
  'the other one',
] as const

const QUESTION_STARTERS = new Set([
  'pode',
  'poderia',
  'sera',
  'como',
  'qual',
  'quais',
  'onde',
  'porque',
  'can',
  'could',
  'would',
  'should',
  'what',
  'where',
  'why',
  'how',
  'is',
  'are',
  'do',
  'does',
  'did',
])

const VETO_WORDS = new Set([
  'se',
  'quando',
  'talvez',
  'caso',
  'nao',
  'nunca',
  'exceto',
  'espera',
  'espere',
  'depois',
  'if',
  'when',
  'maybe',
  'perhaps',
  'unless',
  'after',
  'except',
  'wait',
  "don't",
  'dont',
  'never',
])

const VETO_PHRASES = [
  'se der',
  'so depois',
  'ainda nao',
  'only if',
  'do not',
  'por que',
  'e depois',
  'and then',
] as const

function trimSeparators(text: string): string {
  let out = text.trim()

  while (out.startsWith(',') || out.startsWith(':') || out.startsWith('-')) {
    out = out.slice(1).trimStart()
  }
  while (out.endsWith(',') || out.endsWith('.') || out.endsWith('!')) {
    out = out.slice(0, -1).trimEnd()
  }

  return out.trim()
}

function detectCorrection(raw: string): { strippedText: string; markers: string[] } | null {
  const markers: string[] = []
  let work = raw.trim()

  while (work.endsWith('.') || work.endsWith('!')) work = work.slice(0, -1).trimEnd()
  let changed = true

  while (changed) {
    changed = false
    const f = fold(work)

    for (const prefix of CORRECTION_PREFIXES) {
      if (f === prefix) {
        markers.push(prefix)

        return { strippedText: '', markers }
      }
      if (f.startsWith(`${prefix} `) || f.startsWith(`${prefix},`)) {
        markers.push(prefix)
        work = trimSeparators(work.slice(prefix.length))
        changed = true
        break
      }
    }
  }
  const fEnd = fold(work)

  for (const suffix of CORRECTION_SUFFIXES) {
    if (
      fEnd.endsWith(` ${suffix}`) ||
      fEnd.endsWith(`, ${suffix}`) ||
      fEnd.endsWith(`,${suffix}`)
    ) {
      markers.push(suffix)
      work = trimSeparators(work.slice(0, work.length - suffix.length))
      break
    }
  }

  return markers.length > 0 ? { strippedText: work, markers } : null
}

function stripPoliteTail(text: string): string {
  let out = text.trim()

  while (out.endsWith('.') || out.endsWith('!')) out = out.slice(0, -1).trimEnd()
  for (const suffix of ['por favor', 'pfv', 'please']) {
    const f = fold(out)

    if (f.endsWith(` ${suffix}`) || f.endsWith(`, ${suffix}`) || f.endsWith(`,${suffix}`)) {
      out = out.slice(0, out.length - suffix.length)
      while (out.endsWith(' ') || out.endsWith(',')) out = out.slice(0, -1)
      break
    }
  }

  return out.trim()
}

/** Classifies a final spoken utterance before local command execution. Partial text must never enter here. */
export function evaluateVoiceUtterance(input: unknown): VoiceGateDecision {
  if (typeof input !== 'string') return { kind: 'empty' }
  const trimmed = input.trim()

  if (!trimmed) return { kind: 'empty' }

  const control = parseLocalVoiceControl(trimmed)

  if (control) return { kind: 'local_control', action: control }

  const correction = detectCorrection(trimmed)

  if (correction) {
    return {
      kind: 'correction',
      strippedText: correction.strippedText,
      markers: correction.markers,
    }
  }

  if (trimmed.includes('?')) return { kind: 'vetoed', reason: 'question' }
  const withoutPolite = stripPoliteTail(trimmed)
  const folded = fold(withoutPolite)
  const words = folded.split(' ').filter(Boolean)

  if (QUESTION_STARTERS.has(words[0] ?? '')) return { kind: 'vetoed', reason: 'question' }
  if (VETO_PHRASES.some((phrase) => folded.includes(phrase))) {
    return { kind: 'vetoed', reason: 'conditional_or_negation' }
  }
  if (words.some((word) => VETO_WORDS.has(word))) {
    return { kind: 'vetoed', reason: 'conditional_or_negation' }
  }
  if (withoutPolite.includes(',') || withoutPolite.includes(';')) {
    return { kind: 'vetoed', reason: 'compound_or_punctuation' }
  }

  return { kind: 'direct', text: trimmed }
}

export type ActionRef = { id: string; label?: string }

export type CorrectionReconciliation<T extends ActionRef> = {
  invalidatedPending: readonly T[]
  keptDispatched: readonly T[]
  needsAlreadyDispatchedNotice: boolean
}

/**
 * Phase 3 correction rule: new speech freezes and invalidates all pending (undispatched) actions,
 * while leaving already-dispatched actions untouched and reporting honestly when any already ran.
 */
export function reconcileVoiceCorrection<T extends ActionRef>(queue: {
  dispatched: readonly T[]
  pending: readonly T[]
}): CorrectionReconciliation<T> {
  return {
    invalidatedPending: [...queue.pending],
    keptDispatched: [...queue.dispatched],
    needsAlreadyDispatchedNotice: queue.dispatched.length > 0,
  }
}
