// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { protectedForms } from '@/mexerica/mcp-discovery/protected-text'
import { confusingNames } from '@/mexerica/outside-signals/confusing-names'
import { inspectToolDeclaration } from '@/mexerica/outside-signals/tool-declaration'

import type { McpToolDeclaration } from './declaration-budget'
import type { ToolRisk } from '@/mexerica/outside-signals/tool-declaration'

const MAX_PROBE_TOOLS = 200
const MAX_TOOL_NAME_LENGTH = 128
const MAX_TOOL_DESCRIPTION_LENGTH = 240
const CONTROL_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

export type McpProbeTool = {
  name: string
  description?: string
  /** Mexerica: why the tool deserves attention, read before the description is cut. */
  risk?: ToolRisk
}

function buildHiddenTokens(values: readonly string[]): string[] {
  const expanded = values.flatMap((value) => [value, value.replace(/^Bearer\s+/iu, '')])

  return protectedForms(expanded)
    .map((value) => value.replace(/\s/gu, ''))
    .filter(Boolean)
}

function containsHiddenToken(text: string, hidden: readonly string[]): boolean {
  if (!text || hidden.length === 0) return false
  const normalized = text.toLowerCase().replace(/\s/gu, '')

  return hidden.some((value) => normalized.includes(value))
}

function sanitizeDescription(
  raw: string | undefined,
  hidden: readonly string[],
): string | undefined {
  if (!raw || containsHiddenToken(raw, hidden)) return undefined
  const collapsed = raw.replace(CONTROL_CHARS, ' ').replace(/\s+/gu, ' ').trim()

  if (!collapsed) return undefined
  if (collapsed.length <= MAX_TOOL_DESCRIPTION_LENGTH) return collapsed

  return `${collapsed.slice(0, MAX_TOOL_DESCRIPTION_LENGTH - 1).trimEnd()}…`
}

/**
 * Suppresses header values, Bearer tokens, base64/base64url forms, and session IDs
 * before truncating or serializing tool metadata, and separates partial pagination
 * from the display cap.
 */
export function sanitizeProbeTools(
  rawTools: readonly McpToolDeclaration[],
  protectedValues: readonly string[],
  declarationPartial?: boolean,
): { tools: McpProbeTool[]; toolCount?: number; partial: boolean; truncated: boolean } {
  const hidden = buildHiddenTokens(protectedValues)
  const safeTools: McpProbeTool[] = []
  const confusing = confusingNames(rawTools.map((tool) => tool.name))

  for (const tool of rawTools) {
    if (containsHiddenToken(tool.name, hidden)) continue
    const name = tool.name.replace(CONTROL_CHARS, ' ').trim().slice(0, MAX_TOOL_NAME_LENGTH)

    if (!name) continue
    const description = sanitizeDescription(tool.description, hidden)

    const risk = inspectToolDeclaration(tool, { confusing, protectedValues })

    safeTools.push({ name, ...(description ? { description } : {}), ...(risk ? { risk } : {}) })
  }

  const partial = Boolean(declarationPartial)
  const displayLimited = safeTools.length > MAX_PROBE_TOOLS
  // Mexerica: a tool that deserves attention comes first, so the display cap never hides it.
  const tools = safeTools
    .toSorted((a, b) => Number(Boolean(b.risk)) - Number(Boolean(a.risk)))
    .slice(0, MAX_PROBE_TOOLS)

  return {
    tools,
    ...(partial ? {} : { toolCount: safeTools.length }),
    partial,
    truncated: displayLimited,
  }
}
