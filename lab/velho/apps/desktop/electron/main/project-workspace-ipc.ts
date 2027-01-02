// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { stillCurrent } from '../account-request.ts'
import { agentAccount } from '../agent/http.ts'
import { requireMainProcessConsent } from '../consent.ts'
import { onPageGone } from '../page-owner.ts'
import { projectScope, verifyTeam, worktreesFor } from '../project-workspaces/service.ts'
import { object } from '../project-workspaces/store.ts'

import { owner } from './local-ipc-owner.ts'

import type {
  WorkspaceChannel,
  WorkspaceRequests,
} from '../../src/mexerica/project-workspaces/contract.ts'
import type { IpcMainInvokeEvent } from 'electron'

const checkedTeams = new WeakMap<
  AbortSignal,
  Map<string, { until: number; ready: Promise<unknown> }>
>()

export function confirm(
  event: IpcMainInvokeEvent,
  message: string,
  detail: string,
  button: string,
) {
  return requireMainProcessConsent(owner(event), {
    title: message,
    message,
    detail,
    confirmLabel: button,
  })
}

export function handler<K extends WorkspaceChannel>(
  name: K,
  run: (
    context: Awaited<ReturnType<typeof ipcContext>>,
    input: WorkspaceRequests[K]['input'],
  ) => unknown,
) {
  return async (
    event: IpcMainInvokeEvent,
    teamId: string,
    input: WorkspaceRequests[K]['input'],
  ) => {
    if (name !== 'project-workspaces:list' && name !== 'project-workspaces:sets' && !object(input))
      throw new Error('Invalid project request')
    const contents = owner(event)
    let gone = false
    const release = onPageGone(contents, () => {
      gone = true
    })

    try {
      const context = await ipcContext(event, teamId, () => gone)
      const result = await run(context, input)

      context.guard()

      return result
    } finally {
      release()
    }
  }
}

export async function ipcContext(event: IpcMainInvokeEvent, teamId: string, gone: () => boolean) {
  const contents = owner(event)
  const account = await agentAccount()

  projectScope(account, teamId)
  const guard = () => {
    stillCurrent(account)
    if (gone() || contents.isDestroyed() || contents !== owner(event))
      throw new Error('Project window changed')
  }

  guard()
  let teams = checkedTeams.get(account.signal)

  if (!teams) {
    teams = new Map()
    checkedTeams.set(account.signal, teams)
  }
  let membership = teams.get(teamId)

  if (!membership || membership.until <= Date.now()) {
    const ready = verifyTeam(account, teamId).catch((error: unknown) => {
      teams.delete(teamId)
      throw error
    })

    membership = { until: Date.now() + 15_000, ready }
    teams.set(teamId, membership)
  }
  await membership.ready
  guard()

  return { event, account, teamId, contents, guard, store: worktreesFor(account, teamId) }
}
