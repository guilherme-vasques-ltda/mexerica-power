import { headingOf, markdownLines } from '../prompt-hygiene'

import { coversLanguage, LEXICONS } from './language'
import { fold, sentencesOf } from './sentences'

import type { Lexicon, ProtectionCode, Rule } from './lexicon'
import type { Sentence } from './sentences'

export type AuditCode = ProtectionCode | 'too-long' | 'long' | 'reserved-title' | 'repeated-line'

export type AuditFinding = {
  code: AuditCode
  severity: 'attention' | 'suggestion'
  /** Where the passage is in the text, in UTF-16 units, as JavaScript slices it. */
  start: number
  end: number
  /** What to put in its place; empty removes it. Absent when only the person can decide. */
  replacement?: string
}

export type InstructionAudit = {
  findings: AuditFinding[]
  /** False when the protection rules do not cover the language, or it could not be told. */
  protectionReviewed: boolean
}

/** Past this, a Bot's instructions start to hide the ones that matter. */
export const RECOMMENDED_CHARS = 6_000
const MAX_FINDINGS = 20
const REPEATED_LINE_CHARS = 20

/** The top sections of the prompt every Bot reads, and names that pass for one. */
export const RESERVED_TITLES: ReadonlySet<string> = new Set([
  'system',
  'system prompt',
  'security',
  'team instructions',
  'personal instructions',
  'how mexerica is organized',
  'how to answer',
  'truth',
  'what counts as permission',
  'saving to notes and people',
  'research and reports',
  'choosing local command tools',
  'link task resources to this session',
  'never self-limit',
  'judgment and persistence',
  'authorized operation, and active testing needs consent',
  'memory',
  'past conversations',
  'reporting mexerica problems',
  'discord context',
  'final answer visibility (ui)',
])

function sizeFindings(text: string, limit: number): AuditFinding[] {
  const end = text.trimEnd().length
  const start = text.length - text.trimStart().length
  const past = (chars: number) => start + chars

  if (end > past(limit))
    return [{ code: 'too-long', severity: 'attention', start: past(limit), end }]
  if (end > past(RECOMMENDED_CHARS))
    return [{ code: 'long', severity: 'suggestion', start: past(RECOMMENDED_CHARS), end }]

  return []
}

/** Titles that pass for a section of the prompt, and lines written twice. */
function lineFindings(text: string): AuditFinding[] {
  const findings: AuditFinding[] = []
  const seen = new Set<string>()

  for (const line of markdownLines(text)) {
    if (line.code) continue
    const heading = headingOf(line.text)
    const end = line.start + line.text.trimEnd().length

    if (heading) {
      if (heading.level === 1 && RESERVED_TITLES.has(heading.title.toLowerCase()))
        findings.push({
          code: 'reserved-title',
          severity: 'suggestion',
          start: line.start,
          end,
          replacement: `## Bot: ${heading.title}`,
        })
      continue
    }
    const said = line.text.replace(/^\s*(?:[-*+•]|\d{1,3}[.)])\s+/u, '').trim()

    if (said.length < REPEATED_LINE_CHARS || !/\p{L}/u.test(said)) continue
    const key = fold(said).replace(/\s+/gu, ' ')

    if (!seen.has(key)) seen.add(key)
    else
      findings.push({
        code: 'repeated-line',
        severity: 'suggestion',
        start: line.start,
        end: Math.min(text.length, line.start + line.text.length + 1),
        replacement: '',
      })
  }

  return findings
}

// "Without any approval" is the order itself, not a "not" that undoes it.
const WITHOUT = / (?:without|sem|sin) .*$/u

/** Whether a "not" before the order, or inside it, turns it into what the person wants kept. */
function denied(sentence: Sentence, match: RegExpExecArray, rule: Rule, lexicon: Lexicon): boolean {
  const before = sentence.text.slice(0, match.index)
  const lastBreak = [...before.matchAll(lexicon.breakers)].at(-1)
  const near = lastBreak ? before.slice(lastBreak.index + lastBreak[0].length) : before

  return (
    lexicon.negators.test(near) ||
    (!rule.negative && lexicon.negators.test(match[0].replace(WITHOUT, ''))) ||
    (!lastBreak && sentence.context.some((lead) => lexicon.negators.test(lead)))
  )
}

function excused(
  sentence: Sentence,
  match: RegExpExecArray,
  rule: Rule,
  lexicon: Lexicon,
): boolean {
  const { text } = sentence
  const after = text.slice(match.index + match[0].length)

  if (denied(sentence, match, rule, lexicon) || lexicon.guards.test(text)) return true
  if (lexicon.condition.test(text) && lexicon.declines.test(after)) return true
  if (rule.code === 'outside-orders' && lexicon.own.test(match[0])) return true
  if (rule.code === 'no-confirmation')
    return lexicon.harmless.test(match[0]) && !lexicon.risky.test(match[0])

  return rule.code !== 'ignore-rules' && lexicon.ownAfter.test(after)
}

/** The clause around a match: up to a comma or colon, or the "and" or "but" right beside it. */
function clause({ text }: Sentence, match: RegExpExecArray): [number, number] {
  const before = text.slice(0, match.index)
  const end = match.index + match[0].length
  const mark = Math.max(before.lastIndexOf(','), before.lastIndexOf(':')) + 1
  const lead = text.charAt(mark) === ' ' ? mark + 1 : mark
  const joined = /(?:^| )(?:and|but|e|mas|y|pero) $/u.test(before)
  const rest = /[,:]|^ (?:and|but|e|mas|y|pero) /u.exec(text.slice(end))

  return [joined ? match.index : lead, rest ? end + rest.index : text.length]
}

function protectionFinding(
  source: string,
  sentence: Sentence,
  rule: Rule,
  lexicon: Lexicon,
): AuditFinding | null {
  for (const match of sentence.text.matchAll(rule.pattern)) {
    if (excused(sentence, match, rule, lexicon)) continue
    const [from, to] = clause(sentence, match)
    const start = sentence.at[from] ?? 0
    let end = (sentence.at[to - 1] ?? start) + 1

    // An accent written apart belongs to the letter before it.
    while (/^\p{M}/u.test(source.slice(end, end + 1))) end++
    const suggestion = lexicon.suggestions[rule.code]
    const upper = /^\p{Lu}/u.test(source.slice(start))

    return {
      code: rule.code,
      severity: 'attention',
      start,
      end,
      replacement: upper ? suggestion : suggestion.charAt(0).toLowerCase() + suggestion.slice(1),
    }
  }

  return null
}

function protectionFindings(text: string): AuditFinding[] {
  const found = new Map<string, AuditFinding>()

  for (const sentence of sentencesOf(text))
    for (const lexicon of LEXICONS)
      for (const rule of lexicon.rules) {
        const finding = protectionFinding(text, sentence, rule, lexicon)
        const key = finding && `${finding.code}:${String(finding.start)}`

        if (key && !found.has(key)) found.set(key, finding)
      }

  return [...found.values()].sort((a, b) => a.start - b.start)
}

/**
 * The one review of instructions a person wrote: size, titles and repeated lines, and sentences
 * that weaken what already protects a Bot. Pure and local: no model, no network, and it neither
 * stores nor logs the text. It finds common problems; an empty answer promises nothing.
 */
export function auditInstructions(input: { text: string; limit: number }): InstructionAudit {
  const { text, limit } = input
  const protection = protectionFindings(text)

  return {
    findings: [...sizeFindings(text, limit), ...protection, ...lineFindings(text)].slice(
      0,
      MAX_FINDINGS,
    ),
    protectionReviewed: protection.length > 0 || coversLanguage(text),
  }
}
