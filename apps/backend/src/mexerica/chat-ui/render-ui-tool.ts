import {
  MAX_BLOCKS_PER_MESSAGE,
  MAX_FALLBACK_LENGTH,
  bindEvidenceCheckToTurnSources,
  evaluateEvidenceCheck,
  fallbackOf,
  getBlockDefinition,
  parseBlock,
} from '@mexerica/chat-ui'
import { tool } from 'ai'
import { z } from 'zod'

import { labelField } from '@/lib/agent/tools-skilled/labeling'

import { rememberEvidenceBlock } from './evidence-registry'
import { getTurnSources, turnLedgerKey } from './turn-sources'
import { normalizeClientUiCatalog } from './ui-catalog-capabilities'

import type { ChatUiBlock, ChatUiCatalogId, TurnEvidenceSource } from '@mexerica/chat-ui'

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
  options: {
    /** Closed list of sources read during this turn, enforced on `evidence-check` blocks. */
    turnSources?: ReadonlyMap<string, TurnEvidenceSource> | readonly TurnEvidenceSource[]
  } = {},
): { ok: true; block: RenderedUiBlock } | { ok: false; reason: string } {
  const parsed = parseBlock(input, { allowedIds })

  if (!parsed.ok) return parsed
  if (parsed.block.type === 'evidence-check') {
    if (options.turnSources !== undefined) {
      const bound = bindEvidenceCheckToTurnSources(parsed.block.props, options.turnSources)

      if (!bound.ok) return { ok: false, reason: bound.reason }
      const normalized = { ...parsed.block, props: bound.props }

      return { ok: true, block: withFallback(normalized) }
    }
    const normalized = { ...parsed.block, props: evaluateEvidenceCheck(parsed.block.props) }

    return { ok: true, block: withFallback(normalized) }
  }

  return { ok: true, block: withFallback(parsed.block) }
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
  /** The conversation, so the transcript keeps only the evidence checks drawn here. */
  sessionId?: string
}) {
  const { allowedIds, turn, sessionId } = options
  const types = allowedIds.map((id) => id.slice(0, id.indexOf('@')))
  const [firstType = 'callout', ...otherTypes] = types

  return tool({
    description:
      `Show a visual block inline in the chat. This app draws: ${allowedIds.join(', ')}. ` +
      'Use it when a block says more than prose: a callout for a warning or tip, an info-card for ' +
      'a few headline numbers, a data-table for rows people will sort or export, sources for the ' +
      'pages and files an answer is based on, evidence-check for important claims with status badges ' +
      '(and mode "compare" requiring at least two distinct sources per claim; internal ' +
      'wiki/notebook/project/document sources must pass the refId returned by read tools in this turn; ' +
      'unverified web sources never yield a confirmed badge; the fallback Markdown is always generated ' +
      'from the verified verdict), a link-preview for one page ' +
      'you point people to, a map for places with known coordinates (up to 50 pins). ' +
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
    execute: async ({ label: _label, ...input }) => {
      if (drawnSoFar(turn) >= MAX_BLOCKS_PER_MESSAGE) {
        return Promise.reject(
          new Error(
            `This message already has ${String(MAX_BLOCKS_PER_MESSAGE)} blocks; write the rest as Markdown.`,
          ),
        )
      }
      const checked = renderUiBlock(input, allowedIds, {
        turnSources: getTurnSources(turn),
      })

      if (!checked.ok) return Promise.reject(new Error(checked.reason))
      countDrawn(turn)
      if (sessionId && checked.block.type === 'evidence-check')
        await rememberEvidenceBlock(sessionId, checked.block)

      return checked.block
    },
  })
}

/** The render_ui tool for a turn whose client announced blocks (MEP-1091); none otherwise. */
export function renderUiTools(ctx: {
  uiCatalog?: readonly string[]
  sessionId: string
  turnKey?: string
  turnId?: string
}): Record<string, ReturnType<typeof createRenderUiTool>> {
  const allowedIds = normalizeClientUiCatalog(ctx.uiCatalog)

  if (!allowedIds) return {}

  return {
    [RENDER_UI_TOOL]: createRenderUiTool({
      allowedIds,
      sessionId: ctx.sessionId,
      ...(ctx.turnKey ? { turn: turnLedgerKey(ctx) } : {}),
    }),
  }
}
