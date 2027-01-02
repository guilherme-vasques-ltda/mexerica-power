import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { stableArgsHash } from './links'
import { linearItemLinks, ready } from './store'

import type { Owner } from './connections'
import type { LinearItemLink } from './store'
import type { DraftScope, LinearMoveResult, TaskConfirmInput } from './task-contract'

export type LinearTaskStart = {
  scope: DraftScope
  projectId: string
  botId: string
  inputHash: string
  queued: boolean
  moved?: LinearMoveResult | 'attempting'
}
export type TaskReceipt = LinearItemLink & {
  kind: 'task-start'
  sessionId: string
  taskStart: LinearTaskStart
}

const leaseMs = 120_000

export const startBusy = () =>
  new AppError(409, 'linear_task_busy', 'This task is already being started')

const issueScope = (owner: Owner, scope: DraftScope) => ({
  kind: 'task-start' as const,
  teamId: owner.teamId,
  userId: owner.userId,
  orgId: scope.orgId,
  issueId: scope.issueId,
})

function asReceipt(row: LinearItemLink | null): TaskReceipt | null {
  return row?.kind === 'task-start' && row.sessionId && row.taskStart ? (row as TaskReceipt) : null
}

export async function taskReceipt(owner: Owner, scope: DraftScope) {
  return asReceipt(await linearItemLinks().findOne(issueScope(owner, scope)))
}

export async function sessionTaskReceipt(teamId: string, userId: string, sessionId: string) {
  return asReceipt(
    await linearItemLinks().findOne({ kind: 'task-start', teamId, userId, sessionId }),
  )
}

export async function claimTaskStart(
  owner: Owner,
  scope: DraftScope,
  input: TaskConfirmInput,
  current: TaskReceipt | null,
): Promise<TaskReceipt> {
  const { projectId, botId, request, moveIssue, locale } = input
  const inputHash = stableArgsHash({ scope, projectId, botId, request, moveIssue, locale })
  const now = new Date()
  const lease = {
    owner: randomUUID(),
    leaseUntil: new Date(now.getTime() + leaseMs),
    updatedAt: now,
  }

  if (current) {
    if (current.leaseUntil && current.leaseUntil > now) throw startBusy()
    if (current.taskStart.inputHash !== inputHash)
      throw new AppError(
        409,
        'linear_task_already_confirmed',
        'This task was confirmed with a different request',
      )
    const claimed = asReceipt(
      await linearItemLinks().findOneAndUpdate(
        {
          _id: current._id,
          state: { $ne: 'done' },
          $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }],
        },
        { $set: lease },
        { returnDocument: 'after' },
      ),
    )

    if (!claimed) throw startBusy()

    return claimed
  }
  await ready()
  const record: TaskReceipt = {
    ...issueScope(owner, scope),
    _id: new ObjectId(),
    ...lease,
    account: scope.accountId,
    state: 'pending',
    createdAt: now,
    sessionId: randomUUID(),
    taskStart: { scope, projectId, botId, inputHash, queued: false },
  }

  try {
    await linearItemLinks().insertOne(record)
  } catch (error) {
    if (isDuplicateKey(error)) throw startBusy()
    throw error
  }

  return record
}

export async function saveTaskStart(
  receipt: TaskReceipt,
  changes: Partial<Pick<LinearTaskStart, 'queued' | 'moved'>>,
  finished = false,
) {
  const taskStart = { ...receipt.taskStart, ...changes }
  const updatedAt = new Date()
  const state = finished ? 'done' : 'partial'
  const result = await linearItemLinks().updateOne(
    { _id: receipt._id, owner: receipt.owner, leaseUntil: { $gt: updatedAt } },
    { $set: { taskStart, updatedAt, state } },
  )

  if (!result.matchedCount) throw startBusy()

  return { ...receipt, taskStart, updatedAt, state } satisfies TaskReceipt
}

export async function releaseTaskStart(receipt: TaskReceipt) {
  await linearItemLinks().updateOne(
    { _id: receipt._id, owner: receipt.owner },
    { $unset: { owner: '', leaseUntil: '' } },
  )
}

export async function forgetFinishedTaskStart(receipt: TaskReceipt) {
  await linearItemLinks().deleteOne({ _id: receipt._id, state: 'done' })
}
