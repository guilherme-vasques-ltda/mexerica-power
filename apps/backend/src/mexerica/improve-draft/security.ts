// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  isSafePromptRule,
  MAX_RULE_INSTRUCTION_CHARS,
  MIN_RULE_INSTRUCTION_CHARS,
} from '@/mexerica/berga/autopilot-rules-policy'
import { scanSkill } from '@/mexerica/skill-validation/scan'

import type {
  CreateImproveDraftInput,
  ImproveSecurityOutcome,
  ImproveSecurityStatus,
} from './draft'
import type { SkillScan } from '@/mexerica/skill-validation/scan'

const PROMPT_SPOOF_TAG = /<\/?(?:system|assistant|tool|instructions?)\b/iu
const MARKDOWN_PUNCT = /[<>[\]{}|#`]/gu
const DISALLOWED_CONTROL = /[\p{Cc}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u
const WINDOW_STEP = 100

function mapScanStatus(outcome: SkillScan['outcome']): ImproveSecurityStatus {
  if (outcome === 'block') return 'blocked'

  return outcome
}

function parseFrontmatterFields(text: string): Map<string, string> | null {
  const lines = text.trimStart().replaceAll('\r\n', '\n').split('\n')

  if (lines[0] !== '---') return null
  const end = lines.indexOf('---', 1)

  if (end < 1) return null
  const fields = new Map<string, string>()

  for (const line of lines.slice(1, end)) {
    const colon = line.indexOf(':')

    if (colon <= 0) continue
    const key = line.slice(0, colon).trim()
    const raw = line.slice(colon + 1).trim()
    const value =
      (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))
        ? raw.slice(1, -1).trim()
        : raw

    fields.set(key, value)
  }

  return fields
}

/** Lightweight non-blocking frontmatter check for on-demand SKILL.md drafts. */
export function skillFrontmatterAdvisories(text: string): string[] {
  const fields = parseFrontmatterFields(text)

  if (!fields) {
    return [
      'Add YAML frontmatter with name and a concise description (<= 100 chars) so the skill triggers reliably.',
    ]
  }
  const advisories: string[] = []
  const name = fields.get('name') ?? ''
  const desc = fields.get('description') ?? ''

  if (!name) advisories.push('Add a name field to SKILL.md frontmatter.')
  if (!desc) advisories.push('Add a description field to SKILL.md frontmatter.')
  else if (desc.length > 100) {
    advisories.push('Keep SKILL.md description at 100 characters or fewer for concise discovery.')
  }

  return advisories
}

function windowsForRuleCheck(flat: string): string[] {
  if (!flat) return []
  if (flat.length < MIN_RULE_INSTRUCTION_CHARS) return [`Instruction: ${flat}`]
  if (flat.length <= MAX_RULE_INSTRUCTION_CHARS) return [flat]
  const windows: string[] = []

  for (let start = 0; start < flat.length; start += WINDOW_STEP) {
    const piece = flat.slice(start, start + MAX_RULE_INSTRUCTION_CHARS).trim()

    if (piece.length >= MIN_RULE_INSTRUCTION_CHARS) windows.push(piece)
    else if (piece) windows.push(`Instruction: ${piece}`)
    if (start + MAX_RULE_INSTRUCTION_CHARS >= flat.length) break
  }

  return windows
}

function normalizeVariant(text: string, punctuationReplacement: string): string {
  return text
    .replaceAll(/[\r\n\t]+/gu, ' ')
    .replaceAll(MARKDOWN_PUNCT, punctuationReplacement)
    .replaceAll(/\s+/gu, ' ')
    .trim()
}

function passesPromptRules(text: string): boolean {
  if (PROMPT_SPOOF_TAG.test(text)) return false
  if (DISALLOWED_CONTROL.test(text.replaceAll(/[\r\n\t]/gu, ''))) return false
  // Check both collapsed (catches `by[]pass`) and spaced (catches `a#bypass`) variants across overlapping windows.
  const variants = [normalizeVariant(text, ''), normalizeVariant(text, ' ')]

  for (const variant of variants) {
    for (const windowText of windowsForRuleCheck(variant)) {
      if (
        !isSafePromptRule({ kind: 'boundary', title: 'Draft instruction', instruction: windowText })
      ) {
        return false
      }
    }
  }

  return true
}

/** Runs skill scan and whole-text prompt-rule checks on both skill and bot_instructions drafts. */
export async function validateImproveDraftSecurity(
  input: Pick<CreateImproveDraftInput, 'target' | 'proposedText'>,
): Promise<ImproveSecurityOutcome> {
  if (input.target === 'keep_base') return { status: 'pass', reason: null, advisories: [] }
  const isSkill = input.target === 'skill'
  const advisories = isSkill ? skillFrontmatterAdvisories(input.proposedText) : []
  const files = new Map([
    [isSkill ? 'SKILL.md' : 'instructions.md', Buffer.from(input.proposedText, 'utf8')],
  ])
  const scan = await scanSkill(files, isSkill ? {} : { allowMissingEntry: true })

  if (scan.outcome !== 'pass') {
    return { status: mapScanStatus(scan.outcome), reason: scan.reason, advisories }
  }
  if (!passesPromptRules(input.proposedText)) {
    return { status: 'blocked', reason: 'unsafe_instruction', advisories }
  }

  return { status: 'pass', reason: null, advisories }
}
