// What one automation may do alone (MEP-1790): the server's answer, read with care, and its requests.
import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'
import { askHome, HomeError } from '../home/client.ts'

import { PERMISSION_KINDS } from './automationAction.ts'

import type { AutomationAction } from './automationAction.ts'

export type AutomationPermission = AutomationAction & {
  id: string
  /** False when the automation changed since: it does not count until allowed again. */
  current: boolean
}

export type AutomationPermissions = {
  state: 'ready' | 'full_access' | 'not_applied' | 'not_started'
  runtimeId?: string
  /** The server can run it with its owner answering what it asks. */
  rehearsal?: true
  permissions: AutomationPermission[]
}

const STATES = ['ready', 'full_access', 'not_applied', 'not_started'] as const

function parsePermission(value: unknown): AutomationPermission[] {
  const { id, kind, target, current } = (value ?? {}) as Record<string, unknown>
  const known = PERMISSION_KINDS.find((each) => each === kind)

  return typeof id === 'string' && known && typeof target === 'string'
    ? [{ id, kind: known, target, current: current === true }]
    : []
}

/** A kind of permission this app does not know is left out; an unknown state reads as not applied. */
export function parsePermissions(value: unknown): AutomationPermissions | null {
  const { state, runtimeId, rehearsal, permissions } = (value ?? {}) as Record<string, unknown>

  if (typeof state !== 'string' || !Array.isArray(permissions)) return null

  return {
    state: STATES.find((each) => each === state) ?? 'not_applied',
    ...(typeof runtimeId === 'string' ? { runtimeId } : {}),
    ...(rehearsal === true ? { rehearsal } : {}),
    permissions: permissions.flatMap(parsePermission),
  }
}

async function answered(request: Promise<unknown>): Promise<AutomationPermissions> {
  const parsed = parsePermissions(await request)

  if (!parsed) throw new HomeError('Unexpected permissions answer', 0)

  return parsed
}

/** Null when this server does not have it, or the automation is not one that takes permissions. */
export async function readPermissions(
  teamId: string,
  triggerId: string,
): Promise<AutomationPermissions | null> {
  try {
    const capabilities = (await askHome(teamId, { kind: 'capabilities' })) as {
      automationPermissions?: unknown
    } | null

    if (capabilities?.automationPermissions !== 1) return null

    return await answered(askHome(teamId, { kind: 'automationPermissions', triggerId }))
  } catch (error) {
    if (error instanceof HomeError && error.status === 404) return null
    throw error
  }
}

export const allowAction = (
  teamId: string,
  triggerId: string,
  action: AutomationAction & { basis?: string },
  onThisComputer = false,
) => answered(askHome(teamId, { kind: 'allowAutomationAction', triggerId, action, onThisComputer }))

export const removePermission = (teamId: string, triggerId: string, permissionId: string) =>
  answered(askHome(teamId, { kind: 'removeAutomationPermission', triggerId, permissionId }))

/** Runs it now, for real, and asks its owner in its conversation; answers which one. */
export async function rehearseAutomation(teamId: string, triggerId: string, requestId: string) {
  const answer = await askHome(teamId, { kind: 'rehearseAutomation', triggerId, requestId })
  const { sessionId } = (answer ?? {}) as { sessionId?: unknown }

  return typeof sessionId === 'string' ? sessionId : undefined
}

export const permissionsQuery = (teamId: string, triggerId: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'automation-permissions', triggerId] as const,
    queryFn: () => readPermissions(teamId, triggerId),
    retry: false,
  })
