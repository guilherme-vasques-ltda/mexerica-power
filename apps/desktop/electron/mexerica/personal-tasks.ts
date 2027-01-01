import { accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'

import type { Reply, Request, TaskScope } from '../../../../packages/personal-areas/src/tasks.ts'

const clockOffset = /^[+-]\d\d:\d\d$/u
const identity = /^[a-f0-9]{24}$/iu

async function personalTasks(_event: unknown, scope: TaskScope, request: Request): Promise<Reply> {
  if (!scope || !identity.test(scope.teamId) || !identity.test(scope.userId) || !request)
    return { ok: false, status: 404 }

  let account

  try {
    account = await signedIn()
  } catch {
    return { ok: false, status: 401 }
  }
  if (scope.server !== account.api || scope.userId !== account.userId)
    return { ok: false, status: 404 }

  const base = `${account.api}/teams/${scope.teamId}/personal-tasks/v1`
  const headers = {
    Authorization: `Bearer ${account.token}`,
    'X-Mexerica-Expected-User': scope.userId,
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    'Content-Type': 'application/json',
  }
  const init = {
    headers,
    signal: accountSignal(account, 20_000),
    cache: 'no-store',
    redirect: 'error',
  } as const

  try {
    let response: Response

    switch (request.kind) {
      case 'capability':
        response = await fetch(`${base}/capability`, init)
        break
      case 'snapshot':
        response = await fetch(`${base}/snapshot`, init)
        break
      case 'week':
        response = await fetch(
          `${base}/week?${String(new URLSearchParams({ zone: request.zone, weekStart: String(request.weekStart) }))}`,
          init,
        )
        break
      case 'meeting-links':
        if (typeof request.noteId !== 'string' || !/^[a-f0-9-]{36}$/iu.test(request.noteId))
          return { ok: false, status: 404 }
        response = await fetch(`${base}/meeting-links/${request.noteId}`, init)
        break
      case 'apply':
        response = await fetch(`${base}/apply`, {
          ...init,
          method: 'POST',
          headers: request.list ? { ...headers, Prefer: 'return=representation' } : headers,
          body: JSON.stringify(request.operation),
        })
        break
      default:
        return { ok: false, status: 404 }
    }

    if (response.ok) {
      const value: unknown = await response.json()

      stillCurrent(account)

      return { ok: true, value }
    }
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: unknown; details?: { offsets?: unknown } }
    } | null

    stillCurrent(account)
    const code = typeof body?.error?.code === 'string' ? body.error.code : undefined
    const choices = body?.error?.details?.offsets
    const offsets =
      code === 'personal_tasks_clock' && Array.isArray(choices)
        ? choices.filter(
            (value): value is string => typeof value === 'string' && clockOffset.test(value),
          )
        : undefined

    return { ok: false, status: response.status, code, offsets }
  } catch {
    return { ok: false, status: account.signal.aborted ? 401 : 0 }
  }
}

export const personalTasksChannels = { 'mexerica:personalTasks': personalTasks }
