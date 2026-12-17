// Berga's memory (MEP-983): only the person's own memories, read and saved in their private chat.
// The tools are the Bots' own, behind the same guard (pause, owner turn, private audience); a team
// memory or any other memory tool never reaches Berga.
import { toolError } from '@/lib/mcp/protocol'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export const BERGA_MEMORY_TOOLS = ['save_memory', 'memory_get'] as const

const nameOf = (definition: unknown) => (definition as { name?: unknown }).name

export function personalMemoryOnly(module: PreviewToolModule): PreviewToolModule {
  const kept = new Set<unknown>(BERGA_MEMORY_TOOLS)

  return {
    definitions: module.definitions
      .filter((definition) => kept.has(nameOf(definition)))
      .map((definition) =>
        nameOf(definition) === 'save_memory'
          ? {
              ...(definition as object),
              description: `${String((definition as { description?: unknown }).description ?? '')} In this chat, only scope "personal".`,
            }
          : definition,
      ),
    handlers(ctx) {
      const { save_memory: save, memory_get: get } = module.handlers(ctx)

      return {
        ...(get ? { memory_get: get } : {}),
        ...(save
          ? {
              save_memory: (args: Record<string, unknown>) =>
                args.scope === 'personal'
                  ? save(args)
                  : Promise.resolve(toolError('Here only scope "personal" can be saved.')),
            }
          : {}),
      }
    },
  }
}
