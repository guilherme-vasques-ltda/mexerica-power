import {
  MAX_BLOCKS_PER_MESSAGE,
  MAX_FALLBACK_LENGTH,
  fallbackOf,
  getBlockDefinition,
  parseBlock,
} from '@mexerica/chat-ui'
import { tool } from 'ai'
import { z } from 'zod'

import { labelField } from '@/lib/agent/tools-skilled/labeling'

import { normalizeClientUiCatalog } from './ui-catalog-capabilities'

import type { ChatUiBlock, ChatUiCatalogId } from '@mexerica/chat-ui'

export const RENDER_UI_TOOL = 'render_ui'

/** Blocks each turn already drew, so the call past the limit is refused while the Bot can still write text. */
const drawnPerTurn = new Map<string, number>()
const TRACKED_TURNS = 500

function drawnSoFar(turn: string | undefined): number {
  return turn ? (drawnPerTurn.get(turn) ?? 0) : 0
}

function countDrawn(turn: string | undefined) {
  if (!turn) return
  const drawn = drawnSoFar(turn) + 1

  drawnPerTurn.delete(turn)
  drawnPerTurn.set(turn, drawn)
  if (drawnPerTurn.size > TRACKED_TURNS) {
    const oldest = drawnPerTurn.keys().next().value

    if (oldest !== undefined) drawnPerTurn.delete(oldest)
  }
}

/** The block as stored and drawn: valid, offered to this client, with its Markdown fallback. */
export type RenderedUiBlock = ChatUiBlock & { fallback: string }

function withFallback(block: ChatUiBlock): RenderedUiBlock {
  return { ...block, fallback: fallbackOf(block).slice(0, MAX_FALLBACK_LENGTH) }
}

/** Validates one block for this client; the reason is written for the Bot to fix its call. */
export function renderUiBlock(
  input: unknown,
  allowedIds: readonly ChatUiCatalogId[],
): { ok: true; block: RenderedUiBlock } | { ok: false; reason: string } {
  const parsed = parseBlock(input, { allowedIds })

  return parsed.ok ? { ok: true, block: withFallback(parsed.block) } : parsed
}

function propsSchema(allowedIds: readonly ChatUiCatalogId[]): z.ZodTypeAny {
  const schemas = allowedIds.flatMap((id) => {
    const definition = getBlockDefinition(id)

    return definition ? [definition.schema as z.ZodTypeAny] : []
  })
  const [first, second, ...rest] = schemas

  if (!first) return z.never()

  return second ? z.union([first, second, ...rest]) : first
}

/**
 * render_ui (MEP-1090): the Bot asks for one block of the shared catalog, limited to the blocks
 * the client announced. The result echoes the validated block with its fallback; the app draws it.
 */
export function createRenderUiTool(options: {
  allowedIds: readonly ChatUiCatalogId[]
  /** The conversation turn, to refuse the block past the per-message limit. */
  turn?: string
}) {
  const { allowedIds, turn } = options
  const types = allowedIds.map((id) => id.slice(0, id.indexOf('@')))
  const [firstType = 'callout', ...otherTypes] = types
  const drafts = [
    types.includes('task-board') && 'task-board for moving proposed tasks between stages',
    types.includes('layout-plan') &&
      'layout-plan for arranging and swapping seats, booths or rooms',
    types.includes('quantity-estimate') &&
      'quantity-estimate for trying quantities and a reserve at a known unit price',
  ].filter(Boolean)

  return tool({
    description:
      `Show a visual block inline in the chat. This app draws: ${allowedIds.join(', ')}. ` +
      'Use it when a block says more than prose: a callout for a warning or tip, an info-card for ' +
      'a few headline numbers, a data-table for rows people will sort or export, sources for the ' +
      'pages and files an answer is based on, a link-preview for one page you point people to, a map for places with known ' +
      'coordinates (up to 50 pins), a message-draft for a text the person will send themselves, such as ' +
      'an email or a WhatsApp message (recipient, subject and the full body, all plain text; the card ' +
      'only copies, it never sends), a status-list for several items that are each done, failed or ' +
      'waiting (the app shows problems first). ' +
      (drafts.length
        ? `Interactive drafts: ${drafts.join(', ')}. Changes are local. Never imply that a task was updated or an order sent. `
        : '') +
      'Keep your text as the answer; the block illustrates it. ' +
      `At most ${String(MAX_BLOCKS_PER_MESSAGE)} blocks per message. ` +
      'Optionally pass fallback: Markdown that says the same for apps that cannot draw it; when ' +
      'omitted, one is generated. The output is an echo of the block; the app draws it.',
    inputSchema: z
      .object({
        label: labelField,
        v: z.literal(1).describe('Envelope version; always 1.'),
        type: z.enum([firstType, ...otherTypes]).describe('The block type.'),
        props: propsSchema(allowedIds).describe('The block content, as the type defines it.'),
        fallback: z
          .string()
          .max(MAX_FALLBACK_LENGTH)
          .optional()
          .describe('Markdown with the same information, for apps that cannot draw the block.'),
      })
      .superRefine(({ label: _label, ...block }, ctx) => {
        const checked = renderUiBlock(block, allowedIds)

        if (!checked.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: checked.reason })
      }),
    execute: ({ label: _label, ...input }) => {
      if (drawnSoFar(turn) >= MAX_BLOCKS_PER_MESSAGE) {
        return Promise.reject(
          new Error(
            `This message already has ${String(MAX_BLOCKS_PER_MESSAGE)} blocks; write the rest as Markdown.`,
          ),
        )
      }
      const checked = renderUiBlock(input, allowedIds)

      if (!checked.ok) return Promise.reject(new Error(checked.reason))
      countDrawn(turn)

      return Promise.resolve(checked.block)
    },
  })
}

/** The render_ui tool for a turn whose client announced blocks (MEP-1091); none otherwise. */
export function renderUiTools(ctx: {
  uiCatalog?: readonly string[]
  sessionId: string
  turnKey?: string
}): Record<string, ReturnType<typeof createRenderUiTool>> {
  const allowedIds = normalizeClientUiCatalog(ctx.uiCatalog)

  if (!allowedIds) return {}

  return {
    [RENDER_UI_TOOL]: createRenderUiTool({
      allowedIds,
      ...(ctx.turnKey ? { turn: `${ctx.sessionId}:${ctx.turnKey}` } : {}),
    }),
  }
}
