// The tool a Bot asks for a pass with, to send its own script's requests to fal.ai on its maker's
// saved key (`relay.ts`). The Bot never sees the key, and gets a pass only in its maker's own turn.
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { makerTurn } from '@/mexerica/research/module'

import { imageAccess } from './orders'
import { giveFalPass, PASS_MAX_REQUESTS } from './relay'

import type { FalRelayDeps } from './relay'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

export const FAL_TOOL = 'fal_key_use'

export type FalModuleDeps = FalRelayDeps & {
  bot: (sessionId: string, teamId: string) => Promise<StorageBot | null>
  /** Whether a turn woken by a post is the maker's own post in their private chat with the Bot. */
  ownerPost?: (ctx: PreviewToolContext) => Promise<boolean>
  /** Where a script outside this server reaches the queue. */
  queueUrl: () => string
}

const input = z
  .object({
    digests: z
      .array(z.string().regex(/^[0-9a-f]{64}$/u))
      .max(PASS_MAX_REQUESTS)
      .default([]),
  })
  .strict()

const DEFINITIONS = [
  {
    name: FAL_TOOL,
    description:
      "Use the person's own fal.ai key, saved in their Settings, from a script you run, without ever seeing the key. It spends their credit: first show them each model, the exact content and the cost, and wait for their yes in the chat. Then pass `digests`, one per approved request: the sha256 in hex of the model id, a line break and the exact JSON body (Mexerica Motion prints it as `envio`). You get a pass that sends each of them once, for an hour. Call it with no digests to follow requests already sent. Never write the pass in the chat or in a file.",
    inputSchema: toolInputJsonSchema(input),
  },
]

const REFUSALS = {
  image_not_allowed:
    'This Agent may not use the fal.ai key yet. Ask with request_user_decision, category `credential`, `secretName` FAL_KEY: the person lets you in on that card.',
  image_key_missing:
    'There is no working fal.ai key. Ask with request_user_decision, category `credential`, `secretName` FAL_KEY: the person saves it on that card.',
  fal_daily_limit: 'This Agent reached its fal.ai requests for today. Tell the person.',
}

const OWNER_ONLY =
  'fal_owner_only: the fal.ai key is used only in a message its owner sent to this Agent, not for other people or automations'

const NEXT =
  'Give the pass to the command in its environment, as MEXERICA_FAL_PASSE. In a script of your own, use the part before # in place of https://queue.fal.run, with the header `Authorization: Key <the part after #>` and the same paths; download the finished file from the address in the result, without that header.'

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

export async function falToolModuleWith(
  ctx: PreviewToolContext,
  deps: FalModuleDeps,
): Promise<PreviewToolModule> {
  if (!deps.settings().enabled) return EMPTY
  const bot = await deps.bot(ctx.sessionId, ctx.teamId)

  if (!bot || ctx.userId !== bot.userId) return EMPTY
  const listed = typeof (await imageAccess(deps, bot)) !== 'string'

  return {
    definitions: listed ? DEFINITIONS : [],
    // Kept while nothing is listed, so a Bot already running reads why its next call was refused.
    handlers: (current) => ({
      [FAL_TOOL]: async (args) => {
        const asked = input.safeParse(args)

        if (!asked.success)
          return toolError(
            `fal_input_invalid: pass up to ${String(PASS_MAX_REQUESTS)} sha256 digests in hex`,
          )
        const turn = await makerTurn(current, bot, deps)

        if (!turn) return toolError(OWNER_ONLY)
        const given = await giveFalPass(deps, bot, turn.turnKey, asked.data.digests)

        if (typeof given === 'string') return toolError(`${given}: ${REFUSALS[given]}`)

        return toolResult({
          pass: `${deps.queueUrl()}#${given.token}`,
          expiresAt: given.expiresAt.toISOString(),
          requests: asked.data.digests.length,
          next: NEXT,
        })
      },
    }),
  }
}
