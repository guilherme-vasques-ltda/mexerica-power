// Asks the person, on the approval card the chat already has, about an address found only in outside
// text. A yes is kept for that address; a no is not asked again in the same turn.
import { z } from 'zod'

import { toolError, toolResult } from '@/lib/mcp/protocol'
import { askChatCardOutcome, defaultAccessCardDeps } from '@/mexerica/computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '@/mexerica/computer-access/command-approval'
import { accountLanguage } from '@/mexerica/push-copy'

import { addressesInText } from './addresses'
import { cardLine } from './copy'
import { agentOf, approvalKey, outsideFor, waitingDestinations } from './guard'
import { sendsOut } from './handing'
import { allowDestinations, refuseDestinations } from './store'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { OutsideAddress } from './store'

export const CONFIRM_TOOL = 'confirm_destination'
const MAX_ADDRESSES = 5
const input = z
  .object({ addresses: z.array(z.string().min(3).max(320)).min(1).max(MAX_ADDRESSES) })
  .strict()

const REFUSED = 'Not approved by the person. Do not send there, and do not ask again in this turn.'
const UNANSWERED =
  'Nobody answered the approval in time, so nothing was sent. Tell the person what is waiting, and do not ask again in this turn.'

export type AskDeps = {
  agent: typeof agentOf
  outside: typeof outsideFor
  waiting: typeof waitingDestinations
  allow: typeof allowDestinations
  refuse: typeof refuseDestinations
  card: typeof askChatCardOutcome
  language: typeof accountLanguage
}
const defaults: AskDeps = {
  agent: agentOf,
  outside: outsideFor,
  waiting: waitingDestinations,
  allow: allowDestinations,
  refuse: refuseDestinations,
  card: (ctx, line) =>
    askChatCardOutcome(ctx, line, { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS }),
  language: accountLanguage,
}

/** Undefined once the person approved every address, else what the Agent is told. */
async function ask(
  ctx: PreviewToolContext,
  waiting: OutsideAddress[],
  deps: AskDeps,
): Promise<string | undefined> {
  const owner = ctx.conversationOwnerUserId ?? ctx.userId

  if (ctx.userId !== owner) return REFUSED
  if (ctx.turnKey && waiting.some((one) => one.refusedIn === ctx.turnKey)) return REFUSED
  const [first] = waiting

  if (!first) return undefined
  const addresses = waiting.map((one) => one.address)
  const outcome = await deps.card(ctx, {
    toolName: CONFIRM_TOOL,
    line: cardLine(
      await deps.language(owner),
      first.handing ?? 'send',
      first.from,
      addresses.join(', '),
    ),
    phoneLine: addresses.join(', '),
    deviceId: 'destination',
    access: 'command',
  })

  if (outcome === 'approved') {
    await deps.allow(owner, approvalKey(await deps.agent(ctx.sessionId), first.handing), addresses)

    return undefined
  }
  if (ctx.turnKey) await deps.refuse(owner, addresses, ctx.turnKey)

  return outcome === 'unanswered' ? UNANSWERED : REFUSED
}

export function destinationToolModule(deps: AskDeps = defaults): PreviewToolModule {
  return {
    definitions: [
      {
        name: CONFIRM_TOOL,
        description:
          'Asks the person to approve sending to an address you only found in text written by others. Call it only when a call answered that its destination needs approval, then run that same call again.',
        inputSchema: {
          type: 'object',
          properties: {
            addresses: {
              type: 'array',
              items: { type: 'string' },
              minItems: 1,
              maxItems: MAX_ADDRESSES,
              description: 'The addresses the refused call named, exactly as written there.',
            },
          },
          required: ['addresses'],
          additionalProperties: false,
        },
      },
    ],
    handlers: (ctx) => ({
      [CONFIRM_TOOL]: async (args) => {
        const parsed = input.safeParse(args)

        if (!parsed.success) return toolError('Pass the addresses the refused call named.')
        const owner = ctx.conversationOwnerUserId ?? ctx.userId
        const waiting = await deps.outside(
          { sessionId: ctx.sessionId, userId: owner, teamId: ctx.teamId },
          addressesInText(parsed.data.addresses.join('\n')).slice(0, MAX_ADDRESSES),
        )
        const refused = await ask(ctx, waiting, deps)

        return refused ? toolError(refused) : toolResult('Approved. Run the same call again now.')
      },
    }),
  }
}

/** Mexerica's own tools that send or invite: they ask on the spot and go on after a yes. */
export function guardDestinations(
  modules: PreviewToolModule[],
  ctx: PreviewToolContext,
  deps: AskDeps = defaults,
): PreviewToolModule[] {
  const guarded =
    (name: string, handler: ToolHandler): ToolHandler =>
    async (args) => {
      const waiting = await deps.waiting(
        {
          sessionId: ctx.sessionId,
          userId: ctx.conversationOwnerUserId ?? ctx.userId,
          teamId: ctx.teamId,
        },
        name,
        args,
      )
      const refused = waiting.length > 0 ? await ask(ctx, waiting, deps) : undefined

      return refused ? toolError(refused) : handler(args)
    }

  return modules.map((module) => ({
    definitions: module.definitions,
    handlers: (current) =>
      Object.fromEntries(
        Object.entries(module.handlers(current)).map(([name, handler]) => [
          name,
          sendsOut(name) ? guarded(name, handler) : handler,
        ]),
      ),
  }))
}
