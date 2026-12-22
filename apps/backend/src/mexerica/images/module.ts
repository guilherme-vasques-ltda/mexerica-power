// The tool a Bot asks for an image with, on its maker's own fal.ai key (MEP-1599). It sends nothing:
// it keeps the order and draws the card where the person sees the text, the size and the most it
// costs. Only the person's own app session can confirm it, never the Bot.
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { makerTurn } from '@/mexerica/research/module'

import { IMAGE_SIZE_NAMES } from './fal'
import { cleanPrompt, imageAccess, proposeImage } from './orders'

import type { ImageDeps, ImageRefusal } from './orders'
import type {
  PreviewToolContext,
  PreviewToolModule,
  PublishPreviewFrame,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

export const IMAGE_TOOL = 'image_create'
/** The card the server draws in the chat; the Bot's own call is a plain tool row. */
export const IMAGE_CARD = 'mexerica_image_order'

export type ImageModuleDeps = ImageDeps & {
  bot: (sessionId: string, teamId: string) => Promise<StorageBot | null>
  /** Whether a turn woken by a post is the maker's own post in their private chat with the Bot. */
  ownerPost?: (ctx: PreviewToolContext) => Promise<boolean>
  publish: PublishPreviewFrame
}

const input = z
  .object({
    prompt: z
      .string()
      .max(2000)
      .refine((text) => cleanPrompt(text).length > 0),
    size: z.enum(IMAGE_SIZE_NAMES).default('square'),
  })
  .strict()

const DEFINITIONS = [
  {
    name: IMAGE_TOOL,
    description:
      "Ask to create one image from a text, on the person's own fal.ai account. Nothing is created or sent yet: the person sees a card with your exact text, the size and the most it can cost, and only they can confirm it. One image per message. Describe the image fully in `prompt`, in English when you can, and leave private data out of it: the text goes to fal.ai. No input photo, editing or video.",
    inputSchema: toolInputJsonSchema(input),
  },
]

const REFUSALS: Partial<Record<ImageRefusal, string>> = {
  image_not_allowed: 'This Bot may not create images. Tell the person.',
  image_key_missing: 'There is no working fal.ai key. Tell the person to add one in Settings.',
  image_secret: 'The text looks like it holds a password or key. Remove it and ask again.',
  image_one_per_message:
    'This message already asked for an image. Wait for the person to write again.',
}

const OWNER_ONLY =
  'image_owner_only: images are asked for only in a message its owner sent to this Bot, not for other people or automations'

const NEXT =
  'Nothing was created. The person sees a card below your message with this text, the size and the most it costs, and confirms or cancels it there, in the Mexerica Desktop app. ' +
  'Point to the card in one short sentence in their language, and never say the image exists or was sent. ' +
  "Once confirmed and ready it shows on the card and is kept in your files, in the 'artifacts' folder. To change anything, ask again in their next message: a new card takes this one's place."

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

export async function imageToolModuleWith(
  ctx: PreviewToolContext,
  deps: ImageModuleDeps,
): Promise<PreviewToolModule> {
  if (!deps.settings().enabled) return EMPTY
  const bot = await deps.bot(ctx.sessionId, ctx.teamId)

  if (!bot || ctx.userId !== bot.userId) return EMPTY
  const listed = typeof (await imageAccess(deps, bot)) !== 'string'

  return {
    definitions: listed ? DEFINITIONS : [],
    // Kept while nothing is listed, so a Bot already running reads why its next call was refused.
    handlers: (current) => ({
      [IMAGE_TOOL]: async (args) => {
        const asked = input.safeParse(args)

        if (!asked.success)
          return toolError(
            'image_input_invalid: the text is missing or too long, or the size is not offered',
          )
        const turn = await makerTurn(current, bot, deps)

        if (!turn) return toolError(OWNER_ONLY)
        const order = await proposeImage(deps, bot, turn, asked.data)

        if (typeof order === 'string')
          return toolError(`${order}: ${REFUSALS[order] ?? 'The image was refused.'}`)
        const toolCallId = `mexerica-image-order-${order._id}`

        await deps
          .publish(current, {
            type: 'tool-input-available',
            toolCallId,
            toolName: IMAGE_CARD,
            input: { mexericaImageOrder: { orderId: order._id } },
          })
          .catch(() => undefined)
        await deps
          .publish(current, {
            type: 'tool-output-available',
            toolCallId,
            output: { orderId: order._id },
          })
          .catch(() => undefined)

        return toolResult({
          status: 'waiting_for_the_person',
          prompt: order.prompt,
          size: order.size,
          maxCostUsd: order.maxCostMicros / 1_000_000,
          next: NEXT,
        })
      },
    }),
  }
}
