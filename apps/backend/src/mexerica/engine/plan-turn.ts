import { calledToolName, toolError, toolResult } from '@/lib/mcp/protocol'
import { activeAudience, services } from '@/mexerica/plugins/runtime'
import { allowed } from '@/mexerica/plugins/service'
import { pluginTools } from '@/mexerica/plugins/tools'

import { planEvidence } from './plan-evidence'
import { issuePlanOffer, readPlanOffer } from './plan-offers'
import { authorizedBot } from './turn-check'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { ChatGrant } from './actions'

const capabilities = 'engine_plan_capabilities'
const proposal = 'plugin_propose'
const denied = () => toolError('This action is unavailable for this conversation.')
const fields = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}

export function nativePlanTools(
  ctx: PreviewToolContext,
  grant: ChatGrant,
  payload: unknown,
  deps = services,
  resolve = activeAudience,
): Record<string, ToolHandler> | undefined {
  const name = calledToolName(payload)

  if (name !== capabilities && name !== proposal) return

  return {
    [name]: async (args) => {
      if (!(await authorizedBot(ctx, grant))) return denied()
      if (name === capabilities) {
        if (Object.keys(args).length !== 1 || !Array.isArray(args.versions)) return denied()
        if (!args.versions.includes(1)) return toolResult({ planTurn: 0 })
      }
      try {
        const who = await resolve(ctx).catch(() => null)

        if (!who || who.wake || !deps.available(ctx).length || ctx.blockCodingPlugins)
          return name === capabilities ? toolResult({ planTurn: 0 }) : denied()
        if (name === capabilities) {
          const module = await pluginTools(ctx, deps, resolve)

          if (!Object.hasOwn(module.handlers(ctx), proposal)) return toolResult({ planTurn: 0 })
          const targets = (await allowed(deps, who, who.botId))
            .filter((c) => c.grants[who.botId] === 'approve')
            .map((c) => ({ id: c.id, project: c.name }))

          return toolResult(
            (await issuePlanOffer(who, ctx.sessionId, who.botId, grant, targets)) ?? {
              planTurn: 0,
            },
          )
        }
        const offer = await readPlanOffer(who, ctx.sessionId, grant)
        const targets = offer?.planOffer?.targets
        const proposalId = offer?.planOffer?.proposalId

        if (
          !targets ||
          !proposalId ||
          !Array.isArray(args.steps) ||
          !args.steps.every((step) =>
            targets.some(
              (target) => target.project === args.project && target.id === fields(step).destination,
            ),
          )
        )
          return denied()
        const meta = fields(fields(fields(payload).params)._meta)
        const evidence =
          offer.negotiations === 1
            ? planEvidence(meta.planTurn, {
                sessionId: ctx.sessionId,
                turnKey: grant.turn,
                proposalId,
              })
            : undefined
        const module = await pluginTools(ctx, deps, resolve, evidence)
        const handler = module.handlers(ctx)[proposal]

        return handler ? await handler(args) : denied()
      } catch {
        return denied()
      }
    },
  }
}
