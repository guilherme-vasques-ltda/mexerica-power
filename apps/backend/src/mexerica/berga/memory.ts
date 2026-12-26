// Berga's memory (MEP-983): only the person's own memories, searched and saved in their private chat.
// The tools are the Bots' own, behind the same guard (pause, owner turn, private audience). Here a
// read is a search in scope "personal" only, never an id or a team record, and every result is
// checked before it reaches the model.
import { toolModuleFromAiSdkTools } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export const BERGA_MEMORY_TOOLS = ['save_memory', 'memory_get'] as const

type Execute = (input: unknown, options: unknown) => unknown
type MemoryTool = { description?: string; execute?: Execute }

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
const refused = (error: string) => ({ ok: false, error })

/** A memory_get Berga may run: a search of the person's own memories, nothing else. */
export function personalLookup(input: unknown): boolean {
  const args = object(input)

  return (
    args.scope === 'personal' &&
    typeof args.query === 'string' &&
    args.query.trim().length > 0 &&
    args.memoryId === undefined &&
    args.tags === undefined
  )
}

function personalResult(output: unknown): boolean {
  const result = object(output)

  if (result.ok === false) return true

  return (
    result.ok === true &&
    result.kind === 'search' &&
    Array.isArray(result.results) &&
    result.results.every((hit) => object(hit).scope === 'personal')
  )
}

const RULES = {
  save_memory: {
    note: 'In this chat, only scope "personal".',
    before: (input: unknown) => object(input).scope === 'personal',
    after: () => true,
  },
  memory_get: {
    note: 'In this chat, only a search (query) in scope "personal"; no memoryId, no tags.',
    before: personalLookup,
    after: personalResult,
  },
} as const

export function personalMemoryTools(tools: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {}

  for (const name of BERGA_MEMORY_TOOLS) {
    const tool = tools[name] as MemoryTool | undefined
    const execute = tool?.execute
    const rule = RULES[name]

    if (!tool || typeof execute !== 'function') continue
    kept[name] = {
      ...tool,
      description:
        (name === 'save_memory'
          ? 'Save a verified durable personal fact or preference after lookup, never a secret. '
          : 'Look up a relevant personal fact before asking again or saving. ') + rule.note,
      execute: async (input: unknown, options: unknown) => {
        if (!rule.before(input)) return refused(`Here: ${rule.note}`)
        const output = await execute(input, options)

        return rule.after(output) ? output : refused('Only the person’s own memories here.')
      },
    }
  }

  return kept
}

export const personalMemoryOnly = (tools: Record<string, unknown>): PreviewToolModule =>
  toolModuleFromAiSdkTools(personalMemoryTools(tools))
