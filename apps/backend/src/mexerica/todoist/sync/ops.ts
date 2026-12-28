// One decision as a Todoist command, and what its answer means for the pair.
import { command } from '../api'

import { hashOf, remoteArgs, versionOf } from './fields'
import { SYNC_FIELDS } from './types'

import type { LocalOp, RemoteOp } from './plan-types'
import type { CommandResult, TodoistCommand } from '../api'
import type { TodoistError } from '../http'

export function commandFor(op: RemoteOp, projectId: string): TodoistCommand {
  const { pair } = op

  switch (op.kind) {
    case 'create':
      return command(
        'item_add',
        { ...remoteArgs(op.values, SYNC_FIELDS), project_id: projectId },
        { uuid: pair.create?.uuid, tempId: pair.create?.tempId },
      )
    case 'update':
      return command('item_update', { id: pair.remoteId, ...remoteArgs(op.values, op.fields) })
    case 'complete':
      return command('item_complete', {
        id: pair.remoteId,
        ...(op.at ? { completed_at: op.at } : {}),
      })
    case 'reopen':
      return command('item_uncomplete', { id: pair.remoteId })
  }
}

const gone = (error: TodoistError) =>
  error.status === 404 || error.reason === 'ITEM_NOT_FOUND' || error.reason === 'NOT_FOUND'

/** What one answer means for the pair. Only a confirmed change moves the last equal version. */
export function settleRemote(op: RemoteOp, result: CommandResult) {
  const { pair } = op

  if (!result.ok) {
    const { error } = result

    if (op.kind === 'reopen' && gone(error)) {
      pair.state = 'ended'
      pair.ended = 'todoist_deleted'
    } else if (
      (op.kind === 'create' || op.kind === 'update') &&
      !gone(error) &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 429
    ) {
      pair.refused = versionOf(op.values)
    }

    return
  }
  switch (op.kind) {
    case 'create':
      if (!result.id) return
      pair.state = 'linked'
      pair.remoteId = result.id
      delete pair.create
      break
    case 'update':
      for (const field of op.fields) pair.base[field] = hashOf(op.values, field)
      break
    case 'complete':
      pair.done = true
      break
    case 'reopen':
      pair.done = false
  }
}

export function settleLocal(op: LocalOp) {
  const { pair } = op

  if (op.kind === 'create') pair.state = 'linked'
  else if (op.kind === 'update') {
    for (const field of op.fields) pair.base[field] = hashOf(op.values, field)
  } else pair.done = op.kind === 'complete'
}
