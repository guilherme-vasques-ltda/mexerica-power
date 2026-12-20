import { getConversation } from '@/lib/agent/db'
import { linkedConversations } from '@/lib/agent/session-resource-lookup'
import { AppError } from '@/lib/errors'

import { readTaskDraft, signTaskDraft } from './task-contract'
import {
  prepareLinkedTask,
  queueTaskRequest,
  taskResourceKey,
  wakeTaskRequest,
} from './task-delivery'
import {
  currentTaskOwner,
  isPrivateTask,
  taskDestination,
  taskOptions,
  taskVisible,
} from './task-destination'
import {
  claimTaskStart,
  forgetFinishedTaskStart,
  releaseTaskStart,
  saveTaskStart,
  taskReceipt,
} from './task-receipt'
import { moveTaskIssue, resolveTaskSource, sourceChanged } from './task-source'

import type { LinearDeps, Owner } from './connections'
import type {
  DraftScope,
  LinearTaskConfirmation,
  LinearTaskPreview,
  TaskConfirmInput,
  TaskPreviewInput,
} from './task-contract'
import type { TaskReceipt } from './task-receipt'

const existing = (sessionId: string) => ({ kind: 'existing', sessionId }) as const
const started = (receipt: TaskReceipt): LinearTaskConfirmation => ({
  kind: 'started',
  sessionId: receipt.sessionId,
  linear:
    receipt.taskStart.moved === 'attempting' ? 'uncertain' : (receipt.taskStart.moved ?? 'off'),
})

async function visibleLink(owner: Owner, scope: DraftScope, ignore?: string) {
  const keys = [scope.orgId, scope.bindingId].map((id) => taskResourceKey(id, scope.issueId))

  for (const key of keys)
    for await (const task of linkedConversations(key))
      if (task.sessionId !== ignore && (await taskVisible(owner, task))) return task.sessionId

  return null
}

async function requireReceiptDestination(owner: Owner, receipt: TaskReceipt, scope: DraftScope) {
  const task = await getConversation(receipt.sessionId, owner.userId, owner.teamId)
  const blocked =
    receipt.state === 'done'
      ? task?.linkedResources?.some(
          (link) => link.key === taskResourceKey(scope.orgId, scope.issueId),
        )
      : task?.archivedAt

  if (blocked)
    throw new AppError(404, 'linear_task_destination_unavailable', 'This Task is not available')
}

export async function previewLinearTask(
  owner: Owner,
  input: TaskPreviewInput,
  deps: LinearDeps = {},
): Promise<LinearTaskPreview> {
  const source = await resolveTaskSource(owner, input, deps.fetch)
  const receipt = await taskReceipt(owner, source.scope)
  const linked = await visibleLink(
    owner,
    source.scope,
    receipt?.state !== 'done' ? receipt?.sessionId : undefined,
  )

  if (linked) return existing(linked)
  if (receipt) await requireReceiptDestination(owner, receipt, source.scope)

  return {
    kind: 'draft',
    draft: signTaskDraft(owner, source.scope),
    identifier: source.issue.identifier,
    audience: 'only-you',
    moveIssue: true,
    ...(await taskOptions(owner, source.scope.accountId)),
  }
}

async function finishMove(
  owner: Owner,
  receipt: TaskReceipt,
  input: TaskConfirmInput,
  deps: LinearDeps,
) {
  const prior = receipt.taskStart.moved

  if (prior) return prior === 'attempting' ? 'uncertain' : prior
  if (!input.moveIssue) return 'off'
  const scope = receipt.taskStart.scope

  try {
    return await moveTaskIssue(
      owner,
      scope,
      {
        authorize: async () => {
          const fresh = await currentTaskOwner(owner.teamId, owner.userId)
          const task = await getConversation(receipt.sessionId, owner.userId, owner.teamId)

          if (
            fresh.membership !== owner.membership ||
            !task ||
            !isPrivateTask(task, owner, input.botId) ||
            task.mexericaProjectId !== input.projectId
          )
            throw new AppError(
              409,
              'linear_task_destination_unavailable',
              'This Task is not available',
            )
          await taskDestination(fresh, scope.accountId, input)
        },
        markAttempt: async () => {
          await saveTaskStart(receipt, { moved: 'attempting' })
        },
      },
      deps.fetch,
    )
  } catch {
    return 'unavailable'
  }
}

export async function confirmLinearTask(
  owner: Owner,
  input: TaskConfirmInput,
  deps: LinearDeps = {},
): Promise<LinearTaskConfirmation> {
  const scope = readTaskDraft(owner, input.draft)

  if (scope.accountId !== input.accountId) throw sourceChanged()
  const source = await resolveTaskSource(owner, scope, deps.fetch)
  const previous = await taskReceipt(owner, scope)
  const linked = await visibleLink(
    owner,
    scope,
    previous?.state !== 'done' ? previous?.sessionId : undefined,
  )

  if (linked) {
    if (previous?.sessionId === linked && previous.account === scope.accountId) {
      wakeTaskRequest(owner, linked)

      return started(previous)
    }

    return existing(linked)
  }
  if (previous) await requireReceiptDestination(owner, previous, scope)
  if (previous?.state === 'done') await forgetFinishedTaskStart(previous)
  const { bot } = await taskDestination(owner, scope.accountId, input)
  let receipt: TaskReceipt = await claimTaskStart(
    owner,
    scope,
    input,
    previous?.state === 'done' ? null : previous,
  )

  try {
    if (!receipt.taskStart.queued) {
      await prepareLinkedTask(owner, receipt, source, bot, input)
      await queueTaskRequest(owner, receipt, source, input, bot.metadata?.locale)
      receipt = await saveTaskStart(receipt, { queued: true })
    }
    const moved = await finishMove(owner, receipt, input, deps)

    return started(await saveTaskStart(receipt, { moved }, true))
  } finally {
    if (receipt.taskStart.queued) wakeTaskRequest(owner, receipt.sessionId)
    await releaseTaskStart(receipt)
  }
}
