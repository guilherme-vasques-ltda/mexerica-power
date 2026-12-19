import { toolError } from '@/lib/mcp/protocol'
import { brandModules } from '@/mexerica/model-brand'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'
import { isBergaSession } from '@/mexerica/berga/marker'
import { AFTER_READ } from '@/mexerica/plugins/turn-guard'

import { spokenOverviewResult } from './berga-call'
import {
  BERGA_DELEGATE,
  EVENT_BY_VOICE,
  bergaActsByVoice,
  delegateByVoice,
} from './berga-delegate-voice'
import { createEventByVoice } from './event-by-voice'
import { heldByVoice } from './origin'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'

const REFUSAL =
  'Not available in a turn started from a live call: only reading and replying to the owner in the private chat are allowed. Tell the owner, in their language, to type the request in the app if they want this done.'

type Deps = {
  held: (sessionId: string) => Promise<boolean>
  /** Whether the conversation is the Berga's own; a test that leaves it out has none. */
  berga?: (sessionId: string) => Promise<boolean>
  ownerChat: (sessionId: string, userId: string) => Promise<string | undefined>
  /** The Berga's one action in a call, confirmed aloud; a test that leaves it out has none. */
  delegate?: (
    ctx: { userId: string; sessionId: string },
    args: unknown,
    handler: ToolHandler,
  ) => Promise<ToolResult>
  /** One simple event, confirmed aloud, in a step forwarded in a call; a test that leaves it out has none. */
  event?: (ctx: { userId: string; sessionId: string }, args: unknown) => Promise<ToolResult>
}

const real: Deps = {
  held: (sessionId) => heldByVoice(sessionId),
  berga: isBergaSession,
  ownerChat: oneToOneChat,
  delegate: delegateByVoice,
  event: createEventByVoice,
}

/** The one read of the Berga's own conversation while it is held, and only as berga-call.ts gives it. */
const BERGA_READ = 'berga_overview'

/**
 * The server's own tools ask nobody before they act, in any access mode. So in a conversation held
 * as started from a live call they are decided here, once, for all of them: only the tools a turn
 * may use after reading another service's data pass (reads, the confirmation card and the reply in
 * the owner's private chat; the same list, turn-guard.ts). Anything else is refused, a tool added
 * later included, and so is every tool when it cannot be told whether the conversation is held.
 * One simple event of the person's own is the one thing created there, in a step forwarded in a
 * call, by a path of its own and the person's yes (event-by-voice.ts).
 *
 * The Berga's own conversation is held tighter: what it answers in a call is read aloud, so it has
 * one tool there, its overview, and gets only what a call may hear of it (berga-call.ts). Forwarding
 * one request to a Bot is the one action it may ask for, decided by the person's own yes inside
 * what they allowed for that call (berga-delegate-voice.ts), and refused in every other case. The read
 * list does not apply to it, and when it cannot be told whether this is the Berga, it is.
 */
export function guardVoiceTurn(
  modules: PreviewToolModule[],
  ctx: Pick<PreviewToolContext, 'sessionId' | 'userId'>,
  deps: Deps = real,
): PreviewToolModule[] {
  return modules.map((module) => ({
    definitions: module.definitions,
    handlers(current) {
      const handlers = module.handlers(current)

      return Object.fromEntries(
        Object.entries(handlers).map(([name, handler]): [string, ToolHandler] => [
          name,
          async (args) => {
            if (await deps.held(ctx.sessionId).catch(() => true)) {
              if (await (deps.berga?.(ctx.sessionId) ?? Promise.resolve(false)).catch(() => true)) {
                // With the server switch off, as it ships, this is refused as every other tool is.
                if (name === BERGA_DELEGATE && deps.delegate && bergaActsByVoice())
                  return deps.delegate(ctx, args, handler)

                return name === BERGA_READ
                  ? spokenOverviewResult(await handler(args))
                  : toolError(REFUSAL)
              }
              // Decided by its own conditions and the person's yes, never by the calendar's tool.
              if (name === EVENT_BY_VOICE && deps.event && bergaActsByVoice())
                return deps.event(ctx, args)
              const allowed = Object.hasOwn(AFTER_READ, name) ? AFTER_READ[name] : undefined
              const chat =
                name === 'channel_post'
                  ? await deps.ownerChat(ctx.sessionId, ctx.userId).catch(() => undefined)
                  : undefined

              if (!allowed?.(args, chat)) return toolError(REFUSAL)
            }

            return handler(args)
          },
        ]),
      )
    },
  }))
}

/** Every tool module of a turn, as the agent gets them: guarded as above, then named as Mexerica's. */
export const heldBrandModules = (
  ctx: Pick<PreviewToolContext, 'sessionId' | 'userId'>,
  modules: PreviewToolModule[],
) => brandModules(guardVoiceTurn(modules, ctx))
