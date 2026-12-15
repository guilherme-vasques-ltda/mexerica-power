// A device tool sends one call frame down the owner's device tunnel and waits
// for its result frame, answering any approval prompt the device raises on the
// way. `local_cua` and `local_browser` are the two; each only names its stream
// and frame.
import { randomUUID } from 'node:crypto'

import { recordDeviceExecAudit } from '@/lib/agent/devices/audit'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { requireShellAccess } from '@/lib/agent/devices/manage-access'
import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { describeDevices, pickDevice } from '@/lib/agent/tools-skilled/local-tools'
import { toolError } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'
import { gateDefaults, installGate, labelOf, notGrantedText } from '@/mexerica/computer-access/gate'
import { assertConversationSendable } from '@/routes/agent/team-scope'

import { publishPreviewFrame } from '../run-frame-bridge'

import { approveAppForComputerUse } from './local-cua-approval'
import { resolveAvailableLocalExecDevices } from './local-exec'

import type { PreviewToolContext } from '../preview-tool-context'
import type { DeviceExecOutcome as DeviceOutcome } from '@/lib/agent/devices/audit'
import type { ToolResult } from '@/lib/mcp/protocol'
import type { GateArgs } from '@/mexerica/computer-access/gate'
import type { AccessCardFn } from '@/mexerica/computer-access/access-card'

/** Covers a human approval (two minutes) plus the call itself. */
export const DEVICE_TOOL_TIMEOUT_MS = 4 * 60_000

type DeviceMessage =
  | { t: 'elicit'; id: string; message: string; meta: Record<string, unknown> }
  | { t: 'result'; result: ToolResult }

export type DeviceToolDeps = {
  devices: (
    ctx: PreviewToolContext,
  ) => Promise<{ deviceId: string; label: string; box?: boolean }[]>
  isMember: (userId: string, teamId: string) => Promise<boolean>
  /** The device's transport owner when the actor may run commands on it now, else null. */
  owner: (ctx: PreviewToolContext, deviceId: string) => Promise<string | null>
  standing?: (typeof gateDefaults)['standing']
  grantConversation?: (typeof gateDefaults)['grantConversation']
  card?: AccessCardFn
  connect: (
    ctx: PreviewToolContext,
    deviceId: string,
    ownerUserId: string,
    purpose: DeviceTool['purpose'],
  ) => Pick<DeviceRuntimeSocket, 'addEventListener' | 'send' | 'close' | 'connect'>
  approve: (
    ctx: PreviewToolContext,
    request: { message: string; meta: Record<string, unknown> },
  ) => Promise<boolean>
  publish: typeof publishPreviewFrame
  audit: typeof recordDeviceExecAudit
  timeoutMs: number
}

/** A tool that sends one call frame to a device and waits for its result frame. */
export type DeviceTool = {
  name: string
  /** How errors name the tool to the model. */
  label: string
  purpose: 'cua' | 'browser'
  /** Why the arguments cannot make a call, if they cannot. */
  invalid: (args: Record<string, unknown>) => string | undefined
  /** The call frame's fields beyond session and turn. */
  frame: (
    args: Record<string, unknown>,
    ctx: PreviewToolContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>
  /** What the device audit log records as the command. */
  audit: (args: Record<string, unknown>) => string
  publishedInput?: (args: Record<string, unknown>) => Record<string, unknown>
  privateOutput?: (args: Record<string, unknown>) => boolean
  available?: (
    args: Record<string, unknown>,
    target: { deviceId: string; ownerUserId: string },
  ) => Promise<string | undefined>
  /** The standing-access kind this call needs (MEP-393); read-only calls need `screen`. */
  accessKind?: (args: Record<string, unknown>) => 'screen' | 'apps' | undefined
  errorReason: string
  noDevice: string
  unsupported: string
}

export const defaultDeviceToolDeps: DeviceToolDeps = {
  devices: resolveAvailableLocalExecDevices,
  isMember: isActiveTeamMember,
  owner: (ctx, deviceId) =>
    // Driving its screen or browser reaches what a shell does.
    requireShellAccess(
      ctx.conversationOwnerUserId ?? ctx.userId,
      ctx.teamId,
      deviceId,
      'exec',
    ).then(
      (device) => device.userId,
      () => null,
    ),
  connect: (ctx, deviceId, ownerUserId, purpose) =>
    new DeviceRuntimeSocket(
      { userId: ownerUserId, actorId: ctx.userId, deviceId, teamId: ctx.teamId, purpose },
      { bus: tunnelBus(), presence: runtimePresenceStore() },
    ),
  ...gateDefaults,
  approve: approveAppForComputerUse,
  publish: publishPreviewFrame,
  audit: recordDeviceExecAudit,
  timeoutMs: DEVICE_TOOL_TIMEOUT_MS,
}

/** Screenshots go to the model, not into the conversation's stored frames. */
function framesOutput(result: ToolResult): unknown {
  return result.content.map((part) =>
    part.type === 'image' ? { type: 'image', mimeType: part.mimeType } : part,
  )
}

function dispatch(
  ctx: PreviewToolContext,
  socket: ReturnType<DeviceToolDeps['connect']>,
  call: Record<string, unknown>,
  deps: DeviceToolDeps,
  gate: GateArgs,
): Promise<{ status: DeviceOutcome; result?: ToolResult }> {
  const { kind, toolLabel } = gate

  return new Promise((resolve) => {
    let settled = false
    const finish = (status: DeviceOutcome, result?: ToolResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.close()
      resolve({ status, ...(result ? { result } : {}) })
    }
    const timer = setTimeout(() => {
      finish('timeout')
    }, deps.timeoutMs)

    installGate(socket, {
      ctx,
      deps,
      call,
      ...gate,
      isSettled: () => settled,
      onRefused: () => {
        finish('rejected', toolError(notGrantedText(kind ?? 'apps', toolLabel)))
      },
    })
    socket.addEventListener('close', () => {
      finish('device_offline')
    })
    socket.addEventListener('message', (event) => {
      let message: DeviceMessage

      try {
        message = JSON.parse(String(event.data)) as DeviceMessage
      } catch {
        finish('error')

        return
      }
      if (message.t === 'result') {
        finish('ok', message.result)

        return
      }
      void deps
        .approve(ctx, message)
        .catch((error: unknown) => {
          logError('agent.local_cua.approval_failed', error, { session_id: ctx.sessionId })

          return false
        })
        .then((accept) => {
          if (!settled) socket.send(JSON.stringify({ t: 'elicit-reply', id: message.id, accept }))
        })
    })
    void socket.connect()
  })
}

/** The device this call may drive, or the error that explains why none. */
export async function resolveDevice(
  ctx: PreviewToolContext,
  tool: DeviceTool,
  requested: string | undefined,
  deps: DeviceToolDeps,
): Promise<string | ToolResult> {
  if (!(await assertConversationSendable(ctx.sessionId, ctx.userId, ctx.teamId)))
    return toolError('This conversation is no longer available.')
  const devices = await deps.devices(ctx)

  if (devices.length === 0) return toolError(tool.noDevice)
  // A page is opened for the user to see, so it defaults to their one screen, never a Box's.
  const screens =
    tool.purpose === 'browser' && !requested ? devices.filter((device) => !device.box) : []
  const deviceId = pickDevice(screens.length > 0 ? screens : devices, requested)

  if (!deviceId) {
    const problem = requested
      ? `Device ${requested} is not available`
      : 'Multiple devices are available'

    return toolError(`${problem}; pass device=<deviceId>, one of: ${describeDevices(devices)}.`)
  }
  if (!(await deps.isMember(ctx.userId, ctx.teamId)))
    return toolError('You are no longer a member of this team.')

  return deviceId
}

export function createDeviceToolHandler(
  ctx: PreviewToolContext,
  tool: DeviceTool,
  deps: DeviceToolDeps = defaultDeviceToolDeps,
) {
  return async (args: Record<string, unknown>): Promise<ToolResult> => {
    const invalid = tool.invalid(args)

    if (invalid) return toolError(invalid)
    const target = await resolveDevice(
      ctx,
      tool,
      typeof args.device === 'string' ? args.device : undefined,
      deps,
    )

    if (typeof target !== 'string') return target
    const deviceId = target
    // Rechecked on every call: a revoked person loses the next action.
    const ownerUserId = await deps.owner(ctx, deviceId)

    if (!ownerUserId) return toolError('This device is not available to you.')

    const unavailable = await tool.available?.(args, { deviceId, ownerUserId })

    if (unavailable) return toolError(unavailable)
    const toolCallId = `nuphos-${randomUUID()}`
    const requestedAt = new Date()

    await deps
      .publish(ctx, {
        type: 'tool-input-available',
        toolCallId,
        toolName: tool.name,
        input: tool.publishedInput?.(args) ?? args,
      })
      .catch(() => {})
    const intent = {
      operationId: toolCallId,
      ownerUserId,
      deviceId,
      actorUserId: ctx.userId,
      conversationOwnerUserId: ctx.conversationOwnerUserId ?? ctx.userId,
      origin: ctx.turnOrigin ?? ('user' as const),
      teamId: ctx.teamId,
      sessionId: ctx.sessionId,
      command: tool.audit(args),
      requestedAt,
    }

    await deps.audit({ ...intent, outcome: 'unknown', finishedAt: null })
    const socket = deps.connect(ctx, deviceId, ownerUserId, tool.purpose)
    const kind = tool.accessKind?.(args)
    const deviceLabel = await labelOf(deps.devices, ctx, deviceId)
    const gate = { deviceId, kind, toolLabel: tool.label, deviceLabel }
    const { status, result } = await dispatch(ctx, socket, await tool.frame(args, ctx), deps, gate)

    await deps.audit({
      ...intent,
      dispatchedAt: requestedAt,
      finishedAt: new Date(),
      outcome: status,
      ...(result?.isError ? { reason: tool.errorReason } : {}),
    })
    const final =
      result ??
      toolError(
        status === 'timeout'
          ? `Timed out waiting for ${tool.label} on the device.`
          : tool.unsupported,
      )

    const privateOutput = tool.privateOutput?.(args) === true

    await deps
      .publish(
        ctx,
        final.isError
          ? {
              type: 'tool-output-error',
              toolCallId,
              errorText: privateOutput
                ? 'Computer Use failed on the device.'
                : final.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n'),
            }
          : {
              type: 'tool-output-available',
              toolCallId,
              output: privateOutput ? { ok: true } : framesOutput(final),
            },
      )
      .catch(() => {})

    return final
  }
}
