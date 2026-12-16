// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '../../config'
import {
  isActionIntent,
  isCuaGateResult,
  isSkybergaGrant,
} from '../../../../../packages/skyberga/src/v1.2.ts'
import type {
  CommandReply,
  CuaGateResult,
  SkybergaGrant,
} from '../../../../../packages/skyberga/src/v1.2.ts'

import { sameGrant } from './session-grant'
import type { SessionOwner } from './session-grant'

const deny = Object.freeze({ kind: 'policy_denied', status: 403 } as const)
const offline = Object.freeze({ kind: 'comm_error' } as const)

type Request =
  | { route: 'action'; grant: SkybergaGrant; intent: unknown }
  | {
      route: 'local_exec'
      grant: SkybergaGrant
      operation: 'exec'
      turnId: string
      command: string
    }
  | {
      route: 'local_cua' | 'local_browser' | 'full_access'
      grant: SkybergaGrant
      operation: string
      turnId: string
      intent: unknown
    }

type PolicyDeps = {
  enabled?: () => boolean
  authorize: (owner: SessionOwner, grant: SkybergaGrant) => boolean | Promise<boolean>
  /** Ask the authenticated device's live gate about this exact request. */
  localGate: (owner: SessionOwner, request: Request) => Promise<unknown>
}

const nativeReads = new Set(['get_window_state', 'list_windows', 'list_apps', 'get_guide'])

function isRequest(value: unknown): value is Request {
  if (
    !value ||
    typeof value !== 'object' ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
  )
    return false
  const request = value as Record<string, unknown>
  const { route, operation, grant, turnId, command, intent } = request
  const keys =
    route === 'action'
      ? ['route', 'grant', 'intent']
      : ['route', 'operation', 'grant', 'turnId', route === 'local_exec' ? 'command' : 'intent']

  if (
    Reflect.ownKeys(request).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(request, key)) ||
    !isSkybergaGrant(grant)
  )
    return false
  if (
    route !== 'action' &&
    (typeof turnId !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(turnId))
  )
    return false
  if (route === 'local_exec')
    return (
      operation === 'exec' &&
      grant.mode === 'act' &&
      typeof command === 'string' &&
      command.length > 0 &&
      command.length <= 8192
    )
  if (!isActionIntent(intent) || !sameGrant(grant, intent.grant)) return false
  if (route === 'action') return true
  if (route === 'local_cua')
    return typeof operation === 'string' && nativeReads.has(operation) && intent.action === 'show'

  return (
    route === 'local_browser' &&
    operation === 'get_browser_state' &&
    intent.action === 'get_browser_state'
  )
}

/** HTTP adapters map the closed IPC errors without adding fields to CommandReply. */
export function skybergaCommandStatus(reply: CommandReply): number {
  if (reply.ok) return 200
  const error = reply.error

  if (error === 'busy_session' || error === 'busy_human' || error === 'stale_generation') return 409
  if (error === 'policy_denied' || error === 'forbidden_surface') return 403

  return error === 'comm_error' ? 503 : 400
}

export function createSkybergaPolicy(deps: PolicyDeps) {
  const enabled = deps.enabled ?? (() => config.mexericaSkyberga.enabled)

  return async (owner: SessionOwner, request: unknown): Promise<CuaGateResult> => {
    try {
      if (!enabled() || !isRequest(request)) return deny
      const exact = structuredClone(request)

      if (!(await deps.authorize(owner, exact.grant))) return deny
      const result = await deps.localGate(owner, exact)

      if (!isCuaGateResult(result)) return offline
      if (result.kind === 'allowed' && (!enabled() || !(await deps.authorize(owner, exact.grant))))
        return deny

      return result
    } catch {
      return offline
    }
  }
}

/** Raw legacy calls have no generation, logical intent or one-shot exec approval.
 * Full Access never upgrades them to scoped requests. A paused session still owns the device. */
export async function allowUnscopedCall(
  enabled: boolean,
  probe: () => Promise<unknown>,
): Promise<boolean> {
  if (!enabled) return true
  try {
    return (await probe()) === false
  } catch {
    return false
  }
}
