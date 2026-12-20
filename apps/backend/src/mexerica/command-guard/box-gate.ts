// Deleting a Box removes the machine and its disk for good, so it asks the person first even
// with Full Access. Agents that ask for every call are asked by the permission bridge.
import { boxToolModule } from '@/lib/claude-code-preview/preview-tools/boxes'
import { toolError } from '@/lib/mcp/protocol'
import { commandApproval } from '@/mexerica/computer-access/command-approval'

import { classifyToolCall } from './classify'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { CommandApproval } from '@/mexerica/computer-access/command-approval'

function approvalFor(ctx: PreviewToolContext): CommandApproval | undefined {
  return commandApproval(
    {
      userId: ctx.userId,
      conversationOwnerUserId: ctx.conversationOwnerUserId,
      teamId: ctx.teamId,
      sessionId: ctx.sessionId,
      origin: ctx.turnOrigin ?? 'user',
      ...(ctx.turnKey ? { turnKey: ctx.turnKey } : {}),
    },
    ctx.agentRuntime,
  )
}

export function gateBoxDelete(
  module: PreviewToolModule,
  ctx: PreviewToolContext,
  approve: CommandApproval | undefined = approvalFor(ctx),
): PreviewToolModule {
  if (!approve) return module

  return {
    ...module,
    handlers: (handlerCtx) => {
      const handlers = module.handlers(handlerCtx)
      const update = handlers.update_box

      if (!update) return handlers

      return {
        ...handlers,
        update_box: async (args) => {
          if (classifyToolCall('update_box', args).catastrophic) {
            const deviceId = typeof args.deviceId === 'string' ? args.deviceId : ''
            const refusal = await approve(
              { deviceId, label: 'Box' },
              `${String(args.action)} the Box ${deviceId} and its disk`,
              undefined,
              false,
              true,
            )

            if (refusal) return toolError(refusal)
          }

          return update(args)
        },
      }
    },
  }
}

/** The Box tools, with deleting a Box asked for first. */
export function gatedBoxToolModule(ctx: PreviewToolContext): PreviewToolModule {
  return gateBoxDelete(boxToolModule(ctx), ctx)
}
