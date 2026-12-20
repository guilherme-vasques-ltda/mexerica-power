import { config } from '@/config'
import { readBatchLimits } from '@/config/mexerica-read-batch'
import { resourceConversation } from '@/lib/agent/session-resources'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { sessionResourceListArgs } from '@/lib/claude-code-preview/preview-tools/session-resources'
import { calledToolName, toolError, toolResult } from '@/lib/mcp/protocol'
import { coordinatorRole } from '@/mexerica/berga/role'
import { turnOnlyReads } from '@/mexerica/plugins/turn-guard'
import { heldByVoice } from '@/mexerica/voice/relay/origin'

import { parseReadPlan, projectResourceCount, readPlan, resourceRead } from './plan'
import { aggregateReadCounts, withReadWorker } from './worker'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'

const name = 'run_batch_script'
const definition = {
  name,
  description: 'Count existing links in this conversation by provider. Test fixture only.',
  inputSchema: toolInputJsonSchema(readPlan),
}
const resourceSchema = JSON.stringify(toolInputJsonSchema(sessionResourceListArgs))
const refused = () => toolError('read_batch_unavailable')
const readArgs = sessionResourceListArgs.parse({ label: 'Count linked resources' })

type Tools = { surface: McpSurface; tools: Record<string, ToolHandler> }
type Request = {
  signal: AbortSignal
  checkToken: () => Promise<boolean>
  loadTools: (ctx: PreviewToolContext) => Promise<Tools>
}
type Grant = NonNullable<typeof config.readBatchTest>
const consumed = new WeakSet<Grant>()
const checking = new WeakSet<Grant>()
const bindRead = (ctx: PreviewToolContext, signal: AbortSignal) => ({
  ...ctx,
  resourceReadOptions: { signal, maxLinks: readBatchLimits.resourcesPerCall },
})

function sameFixture(ctx: PreviewToolContext, grant: Grant) {
  return (
    ctx.userId === grant.userId &&
    (ctx.conversationOwnerUserId ?? ctx.userId) === grant.userId &&
    ctx.teamId === grant.teamId &&
    ctx.sessionId === grant.sessionId &&
    ctx.turnKey === grant.turnKey &&
    ctx.callerTurnKey === grant.turnKey &&
    ctx.turnHuman === true &&
    ctx.turnOrigin === 'user' &&
    ctx.callerTurnOrigin === 'user' &&
    ctx.agentRuntime === 'claude-code' &&
    !ctx.bergaRole
  )
}

function resourceHandler({ surface, tools }: Tools) {
  const found = surface.toolDefinitions.filter(
    (entry): entry is { name: string; inputSchema: unknown } =>
      Boolean(entry && typeof entry === 'object' && 'name' in entry && entry.name === resourceRead),
  )

  return found.length === 1 &&
    JSON.stringify(found[0]?.inputSchema) === resourceSchema &&
    Object.hasOwn(tools, resourceRead)
    ? tools[resourceRead]
    : undefined
}

async function within<T>(signal: AbortSignal, work: () => Promise<T>) {
  signal.throwIfAborted()
  const stop = Promise.withResolvers<never>()
  const abort = () => {
    stop.reject(signal.reason)
  }

  signal.addEventListener('abort', abort, { once: true })
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => {
        signal.throwIfAborted()

        return work()
      }),
      stop.promise,
    ])

    signal.throwIfAborted()

    return result
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

async function permitted(ctx: PreviewToolContext, request: Request, signal: AbortSignal) {
  if (!(await within(signal, request.checkToken))) return false
  const conversation = await resourceConversation(bindRead(ctx, signal))
  const turn = conversation.claudeCodePreviewContext

  signal.throwIfAborted()
  if (
    conversation.archivedAt ||
    conversation.userId !== ctx.userId ||
    conversation.agentRuntime !== ctx.agentRuntime ||
    coordinatorRole(conversation, ctx) ||
    !turn?.activeTurnHuman ||
    turn.activeTurnKey !== ctx.turnKey ||
    turn.activeTurnOrigin !== 'user'
  )
    return false

  if (await within(signal, () => turnOnlyReads(ctx))) return false

  return !(await within(signal, () => heldByVoice(ctx.sessionId)))
}

function run(ctx: PreviewToolContext, grant: Grant, request: Request): ToolHandler {
  return async (args) => {
    const plan = parseReadPlan(args)

    if (!plan || consumed.has(grant) || checking.has(grant)) return refused()
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(readBatchLimits.timeoutMs)])

    try {
      if (!(await permitted(ctx, request, signal))) return refused()
      if (consumed.has(grant) || checking.has(grant)) return refused()
      consumed.add(grant)

      const total = await aggregateReadCounts(
        grant.binary,
        plan.length,
        signal,
        async (i, active) => {
          const query = plan[i]

          if (!query || !(await permitted(ctx, request, active))) return
          const target = resourceHandler(
            await within(active, () => request.loadTools(bindRead(ctx, active))),
          )

          active.throwIfAborted()
          if (!target) return
          const result = await target(readArgs)

          if (!(await permitted(ctx, request, active))) return

          return projectResourceCount(result, query.provider)
        },
      )

      if (!(await permitted(ctx, request, signal))) return refused()

      return toolResult({ total, reads: plan.length })
    } catch {
      return refused()
    }
  }
}

export async function addReadBatch(
  base: Tools,
  ctx: PreviewToolContext,
  payload: unknown,
  request: Request,
): Promise<Tools> {
  const grant = config.readBatchTest
  const listing = (payload as { method?: unknown } | null)?.method === 'tools/list'

  if (
    config.nodeEnv !== 'test' ||
    !grant ||
    consumed.has(grant) ||
    checking.has(grant) ||
    !(listing || calledToolName(payload) === name) ||
    !sameFixture(ctx, grant) ||
    !resourceHandler(base)
  )
    return base

  if (listing) {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(1000)])

    checking.add(grant)
    try {
      if (!(await permitted(ctx, request, signal))) return base
      await withReadWorker(grant.binary, signal, () => null)
      signal.throwIfAborted()
    } catch {
      return base
    } finally {
      checking.delete(grant)
    }

    return {
      ...base,
      surface: { ...base.surface, toolDefinitions: [...base.surface.toolDefinitions, definition] },
    }
  }

  return { ...base, tools: { ...base.tools, [name]: run(ctx, grant, request) } }
}
