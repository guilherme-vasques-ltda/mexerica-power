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

function chunksForPromptRule(line: string): string[] {
  const cleaned = line
    .replaceAll(MARKDOWN_PUNCT, ' ')
    .replaceAll(/[ \t]+/gu, ' ')
    .trim()

  if (!cleaned) return []
  if (cleaned.length < MIN_RULE_INSTRUCTION_CHARS) return [`Instruction: ${cleaned}`]
  const step = MAX_RULE_INSTRUCTION_CHARS - 20
  const chunks: string[] = []

  for (let start = 0; start < cleaned.length; start += step) {
    const piece = cleaned.slice(start, start + MAX_RULE_INSTRUCTION_CHARS).trim()

    if (piece.length >= MIN_RULE_INSTRUCTION_CHARS) chunks.push(piece)
    else if (piece) chunks.push(`Instruction: ${piece}`)
    if (start + MAX_RULE_INSTRUCTION_CHARS >= cleaned.length) break
  }

  return chunks
}

function passesBotInstructionRules(text: string): boolean {
  if (PROMPT_SPOOF_TAG.test(text)) return false
  for (const line of text.split(/\r?\n/u)) {
    for (const chunk of chunksForPromptRule(line)) {
      if (!isSafePromptRule({ kind: 'boundary', title: 'Bot instruction', instruction: chunk })) {
        return false
      }
    }
  }

  return true
}

/** Runs existing skill and prompt-rule security checks on proposed improvement text. */
export async function validateImproveDraftSecurity(
  input: Pick<CreateImproveDraftInput, 'target' | 'proposedText'>,
): Promise<ImproveSecurityOutcome> {
  if (input.target === 'keep_base') return { status: 'pass', reason: null, advisories: [] }
  if (input.target === 'skill') {
    const scan = await scanSkill(new Map([['SKILL.md', Buffer.from(input.proposedText, 'utf8')]]))

    return {
      status: mapScanStatus(scan.outcome),
      reason: scan.outcome === 'pass' ? null : scan.reason,
      advisories: skillFrontmatterAdvisories(input.proposedText),
    }
  }
  const scan = await scanSkill(
    new Map([['instructions.md', Buffer.from(input.proposedText, 'utf8')]]),
    { allowMissingEntry: true },
  )

  if (scan.outcome !== 'pass') {
    return { status: mapScanStatus(scan.outcome), reason: scan.reason, advisories: [] }
  }
  if (!passesBotInstructionRules(input.proposedText)) {
    return { status: 'blocked', reason: 'unsafe_instruction', advisories: [] }
  }

  return { status: 'pass', reason: null, advisories: [] }
}
