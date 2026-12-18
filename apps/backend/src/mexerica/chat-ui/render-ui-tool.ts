import {
  MAX_BLOCKS_PER_MESSAGE,
  buildEnvelopeSchema,
  fallbackOf,
  filterCatalogIds,
  parseBlock,
} from '@mexerica/chat-ui'
import { tool } from 'ai'

import type { ChatUiBlock, ChatUiCatalogId } from '@mexerica/chat-ui'

export type RenderedUiBlock = ChatUiBlock & { fallback: string }

export type UiBlockCounter = { count: number }

export type CreateRenderUiToolOptions = {
  allowedCatalog?: readonly string[]
  maxBlocks?: number
  counter?: UiBlockCounter
}

function buildDescription(allowed: readonly ChatUiCatalogId[]): string {
  return (
    `Render a validated inline UI block in the chat (${allowed.join(', ')}). ` +
    'Use this when a summary card, callout, rich sortable table, or source list is clearer than plain prose. ' +
    `At most ${MAX_BLOCKS_PER_MESSAGE} UI blocks per message; keep JSON under 64 KB and always include a concise Markdown fallback. ` +
    'Output of this tool is the validated block with fallback populated; the client draws the block.'
  )
}

export function createRenderUiTool(options: CreateRenderUiToolOptions) {
  const allowed = filterCatalogIds(options.allowedCatalog ?? [])
  const maxBlocks = options.maxBlocks ?? MAX_BLOCKS_PER_MESSAGE
  const counter: UiBlockCounter = options.counter ?? { count: 0 }

  return tool({
    description: buildDescription(allowed),
    inputSchema: buildEnvelopeSchema(allowed),
    execute: (input: unknown): RenderedUiBlock => {
      if (allowed.length === 0) {
        throw new Error(
          'This client does not support inline UI blocks. Write the response in plain Markdown.',
        )
      }

      if (counter.count >= maxBlocks) {
        throw new Error(
          `UI block limit reached (maximum ${maxBlocks} blocks per message). Write the remaining content in Markdown.`,
        )
      }

      const parsed = parseBlock(input, { allowedIds: allowed })

      if (!parsed.ok) {
        throw new Error(`Invalid UI block: ${parsed.reason}`)
      }

      counter.count += 1
      const fallback = fallbackOf(parsed.block)

      return { ...parsed.block, fallback }
    },
  })
}

/**
 * Returns the `render_ui` tool set only when the client explicitly announced at
 * least one supported catalog ID. Legacy clients (missing or empty `uiCatalog`)
 * never receive the tool.
 */
export function renderUiToolSet(
  uiCatalog: readonly string[] | undefined,
  options?: { maxBlocks?: number; counter?: UiBlockCounter },
): Record<string, ReturnType<typeof createRenderUiTool>> {
  const allowed = filterCatalogIds(uiCatalog)

  if (allowed.length === 0) return {}

  return {
    render_ui: createRenderUiTool({
      allowedCatalog: allowed,
      maxBlocks: options?.maxBlocks,
      counter: options?.counter,
    }),
  }
}
