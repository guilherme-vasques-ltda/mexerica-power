// Checks the pages and searches our own tools bring, before the Bot gets them.
import { ownSearchSignals, textsOf } from '@/mexerica/outside-signals/tool-result'

import { warningBlock } from './warning'
import { readCheck } from './wiring'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { ReadCheck } from './wiring'

const READS_OUTSIDE: ReadonlySet<string> = new Set([
  'web_search',
  'web_fetch',
  'social_search',
  'research_search',
  'research_read_page',
])

const checked =
  (name: string, handler: ToolHandler, check: ReadCheck): ToolHandler =>
  async (args) => {
    const result = await handler(args)
    const content = (result as { content?: unknown }).content

    if (!Array.isArray(content) || (result as { isError?: unknown }).isError === true) return result
    if (!check.on()) return result
    await check.noteAddresses(content, 'page')
    const known = ownSearchSignals(name, result).length > 0

    if (!(await check.suspicious(textsOf(content), known))) return result

    // Last, because the app reads the sources from the first block.
    return { ...result, content: [...(content as unknown[]), warningBlock()] } as typeof result
  }

export function checkOwnReads(
  modules: PreviewToolModule[],
  ctx: PreviewToolContext,
  check: ReadCheck = readCheck(ctx),
): PreviewToolModule[] {
  return modules.map((module) => ({
    definitions: module.definitions,
    handlers: (current) =>
      Object.fromEntries(
        Object.entries(module.handlers(current)).map(([name, handler]) => [
          name,
          READS_OUTSIDE.has(name) ? checked(name, handler, check) : handler,
        ]),
      ),
  }))
}
