import { getConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { currentRuntimeCaller, mintedSinceMove } from '@/mexerica/device-apps/runtime-caller'

import { consumeLinearToolCall } from './limits'
import { taskResourceKey } from './task-delivery'
import { currentTaskOwner, isPrivateTask, taskDestination } from './task-destination'
import { sessionTaskReceipt } from './task-receipt'
import { resolveTaskSource } from './task-source'
import { issueArgs } from './tool-args'
import { LINEAR_TOOLS, linearToolDefinitions } from './tool-definitions'
import { explainLinearError, issueReferenceId, linearDataResult } from './tool-runtime'

import type { TaskReceipt } from './task-receipt'
import type { LinearToolDeps } from './tool-runtime'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const deny = () =>
  new AppError(
    403,
    'linear_not_allowed',
    'Only the person who started this Task can use its Linear issue',
  )
const getIssue = LINEAR_TOOLS.getIssue

function signedTaskTurn(ctx: PreviewToolContext) {
  const caller = currentRuntimeCaller()

  if (
    caller?.userId !== ctx.userId ||
    caller.teamId !== ctx.teamId ||
    caller.sessionId !== ctx.sessionId ||
    !ctx.callerTurnKey ||
    ctx.callerTurnOrigin !== 'user'
  )
    throw deny()

  return { turnKey: ctx.callerTurnKey, mintedAt: caller.mintedAt }
}

async function linkedTaskOwner(ctx: PreviewToolContext, receipt: TaskReceipt) {
  if (
    ctx.userId !== receipt.userId ||
    ctx.teamId !== receipt.teamId ||
    ctx.sessionId !== receipt.sessionId
  )
    throw deny()
  const owner = await currentTaskOwner(ctx.teamId, ctx.userId)
  const task = await getConversation(ctx.sessionId, ctx.userId, ctx.teamId)
  const { scope, botId, projectId } = receipt.taskStart
  const link = task?.linkedResources?.find(
    (resource) => resource.key === taskResourceKey(scope.orgId, scope.issueId),
  )

  if (!task || !isPrivateTask(task, owner, botId) || task.mexericaProjectId !== projectId || !link)
    throw deny()
  await taskDestination(owner, scope.accountId, { projectId, botId })

  return { owner, task, link }
}

export async function linkedTaskToolModule(
  ctx: PreviewToolContext,
  deps: LinearToolDeps,
): Promise<PreviewToolModule | null> {
  if (deps.accounts) return null
  const empty = { definitions: [], handlers: () => ({}) }
  const receipt = await sessionTaskReceipt(
    ctx.teamId,
    ctx.conversationOwnerUserId ?? ctx.userId,
    ctx.sessionId,
  ).catch(() => undefined)

  if (receipt === undefined) return empty
  if (!receipt) return null

  if (ctx.turnOrigin !== 'user' || ctx.turnHuman !== true) return empty
  const available = await linkedTaskOwner(ctx, receipt).catch(() => null)

  if (!available) return empty
  const scope = receipt.taskStart.scope

  return {
    definitions: linearToolDefinitions.filter((tool) => tool.name === getIssue),
    handlers: (callCtx) => ({
      [getIssue]: async (raw) => {
        try {
          const caller = signedTaskTurn(callCtx)
          const args = issueArgs.parse(raw)

          if (args.accountId && args.accountId !== scope.accountId) throw deny()
          const { owner, task, link } = await linkedTaskOwner(callCtx, receipt)
          const turn = task.claudeCodePreviewContext
          const id = issueReferenceId(args.issue)

          if (
            turn?.activeTurnKey !== caller.turnKey ||
            turn.activeTurnOrigin !== 'user' ||
            turn.activeTurnHuman !== true ||
            !mintedSinceMove(caller.mintedAt, task.runtimeMigration?.movedAt) ||
            (id !== scope.issueId && id.toLowerCase() !== link.title.toLowerCase())
          )
            throw deny()
          await (deps.consumeLimit ?? consumeLinearToolCall)(callCtx, scope.accountId, deps.now?.())
          const { issue } = await resolveTaskSource(owner, scope, deps.fetch, true)

          return linearDataResult({ issue })
        } catch (error) {
          return explainLinearError(error)
        }
      },
    }),
  }
}
