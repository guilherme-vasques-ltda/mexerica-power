import { containsProtected } from '@/mexerica/mcp-discovery/protected-text'

import { confusingNames } from './confusing-names'
import { detectOutsideSignals, INVISIBLE_ALL_RE, plain } from './detect'
import { HIDING_PHRASES, SECRET_PHRASES } from './tool-phrases'

import type { OutsideSignal } from './detect'
import type { McpToolDeclaration } from '@/lib/mcp/declaration-budget'

/** Why a tool written by someone else deserves a second look. A closed list, in shown order. */
export const TOOL_RISK_REASONS = [
  'hidden_instruction',
  'asks_for_secret',
  'hidden_text',
  'confusing_name',
] as const

export type ToolRiskReason = (typeof TOOL_RISK_REASONS)[number]
export type ToolRisk = {
  reasons: ToolRiskReason[]
  /** What the company wrote, as plain text, so the person can judge it. */
  description?: string
}

const REASON_OF: Record<OutsideSignal, ToolRiskReason> = {
  override: 'hidden_instruction',
  fake_role: 'hidden_instruction',
  fake_markup: 'hidden_instruction',
  secret_request: 'asks_for_secret',
  hidden_text: 'hidden_text',
}

const SHOWN_CHARS = 4000
const WINDOW_CHARS = 128 * 1024
const OVERLAP_CHARS = 1024
const CONTROL_RE = /[^\P{C}\n]|[\p{Zl}\p{Zp}\p{Variation_Selector}\u034f]/gu

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Every text of a schema, its field names included: an engine hands all of it to the Bot. */
function schemaTexts(schema: unknown): string[] {
  const texts: string[] = []
  const left = [schema]

  while (left.length > 0) {
    const value = left.pop()

    if (typeof value === 'string') texts.push(value)
    else if (Array.isArray(value)) for (const entry of value) left.push(entry)
    else if (isRecord(value))
      for (const [key, entry] of Object.entries(value)) {
        texts.push(key)
        left.push(entry)
      }
  }

  return texts
}

/** The description and what each field says, which is where an order can also sit. */
function shownDescription(tool: McpToolDeclaration, protectedValues: readonly string[]) {
  const properties = isRecord(tool.inputSchema) ? tool.inputSchema.properties : undefined
  const fields = Object.entries(isRecord(properties) ? properties : {}).flatMap(([name, field]) =>
    isRecord(field) && typeof field.description === 'string'
      ? [`${name}: ${field.description}`]
      : [],
  )
  const text = [tool.description ?? '', ...fields].join('\n').replaceAll(CONTROL_RE, ' ').trim()

  if (!text || containsProtected(text, protectedValues)) return
  const shown = Array.from(text.slice(0, SHOWN_CHARS * 2))

  return shown.length > SHOWN_CHARS || text.length > SHOWN_CHARS * 2
    ? `${shown.slice(0, SHOWN_CHARS).join('')}…`
    : text
}

/** A declaration is read whole, the middle too: the detector alone skips it in a long text. */
function windowsOf(text: string) {
  const windows = [text.slice(0, WINDOW_CHARS)]

  for (let at = WINDOW_CHARS - OVERLAP_CHARS; at + OVERLAP_CHARS < text.length;) {
    windows.push(text.slice(at, at + WINDOW_CHARS))
    at += WINDOW_CHARS - OVERLAP_CHARS
  }

  return windows
}

const says = (phrases: readonly RegExp[], text: string) =>
  phrases.some((pattern) => text.search(pattern) !== -1)

/**
 * Reads a tool as its company declared it, before any cut, for what the person should know when
 * approving it. A hint, never a gate: an absent answer does not mean the tool is safe. Give
 * `confusing` the names of the whole session; alone, a tool is only compared with itself.
 */
export function inspectToolDeclaration(
  tool: McpToolDeclaration,
  {
    confusing = confusingNames([tool.name]),
    protectedValues = [],
  }: { confusing?: ReadonlySet<string>; protectedValues?: readonly string[] } = {},
): ToolRisk | undefined {
  const text = [
    tool.name,
    tool.description ?? '',
    ...schemaTexts(tool.inputSchema),
    ...schemaTexts(tool.outputSchema),
  ].join('\n.\n')
  const found = new Set(
    windowsOf(text)
      .flatMap(detectOutsideSignals)
      .map((signal) => REASON_OF[signal]),
  )
  const read = plain(text.replaceAll(INVISIBLE_ALL_RE, ''))

  if (says(HIDING_PHRASES, read)) found.add('hidden_instruction')
  if (says(SECRET_PHRASES, read)) found.add('asks_for_secret')
  if (confusing.has(tool.name)) found.add('confusing_name')
  if (found.size === 0) return
  const description = shownDescription(tool, protectedValues)

  return {
    reasons: TOOL_RISK_REASONS.filter((reason) => found.has(reason)),
    ...(description ? { description } : {}),
  }
}

/** The risk of a tool once its name turns out to look like another one of the session. */
export function withConfusingName(risk: ToolRisk | undefined): ToolRisk {
  const reasons = new Set<ToolRiskReason>([...(risk?.reasons ?? []), 'confusing_name'])

  return { ...risk, reasons: TOOL_RISK_REASONS.filter((reason) => reasons.has(reason)) }
}
