// A device tool sends one call frame down the owner's device tunnel and waits
// for its result frame, answering any approval prompt the device raises on the
// way. `local_cua` and `local_browser` are the two; each only names its stream
// and frame.
import { randomUUID } from 'node:crypto'

import { recordDeviceExecAudit } from '@/lib/agent/devices/audit'
import {
  canUseComputerAccess,
  computerAccessOf,
  requireComputerAccessManager,
} from '@/lib/agent/devices/computer-access'
import {
  grantComputerAccessInConversation,
  hasComputerAccessGrant,
} from '@/lib/agent/devices/computer-access-grants'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { requireShellAccess } from '@/lib/agent/devices/manage-access'
import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { describeDevices, pickDevice } from '@/lib/agent/tools-skilled/local-tools'
import { toolError } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'
import { assertConversationSendable } from '@/routes/agent/team-scope'

import { publishPreviewFrame } from '../run-frame-bridge'

import { approveAppForComputerUse } from './local-cua-approval'
import { resolveAvailableLocalExecDevices } from './local-exec'

import type { PreviewToolContext } from '../preview-tool-context'
import type { DeviceExecOutcome as DeviceOutcome } from '@/lib/agent/devices/audit'
import type { ToolResult } from '@/lib/mcp/protocol'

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
  /**
   * Standing access (MEP-393): whether the actor's own standing grant, or a
   * one-off grant the owner approved in this conversation, lets this call run
   * without a card. `kind` is the access the call needs; undefined is the
   * device's current standing switches. Null means the device is gone.
   */
  standing?: (
    ctx: PreviewToolContext,
    deviceId: string,
    kind?: 'screen' | 'apps',
  ) => Promise<boolean | null>
  /** Remembers a one-off approval for the rest of this conversation. */
  grantConversation?: (
    ctx: PreviewToolContext,
    deviceId: string,
    kind: 'screen' | 'apps',
  ) => Promise<void>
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
  /** The standing-access kind this call needs (MEP-393); read-only calls need `screen`. */
  accessKind?: (args: Record<string, unknown>) => 'screen' | 'apps'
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
  standing: async (ctx, deviceId, kind) => {
    const need = kind ?? 'apps'
    const device = await requireComputerAccessManager(ctx.userId, ctx.teamId, deviceId).catch(
      () => null,
    )

    if (!device) return null
    if (canUseComputerAccess(device, ctx.userId, ctx.teamId, need)) return true

    // A one-off approval this conversation's owner gave on the chat card runs
    // without another card, for this conversation only.
    return hasComputerAccessGrant({
      sessionId: ctx.sessionId,
      ownerUserId: ctx.userId,
      deviceId,
      kind: need,
    }).catch(() => false)
  },
  grantConversation: async (ctx, deviceId, kind) => {
    await grantComputerAccessInConversation({
      sessionId: ctx.sessionId,
      ownerUserId: ctx.userId,
      deviceId,
      kind,
    })
  },
  approve: approveAppForComputerUse,
  publish: publishPreviewFrame,
  audit: recordDeviceExecAudit,
  timeoutMs: DEVICE_TOOL_TIMEOUT_MS,
}

/** What the owner is asked, in the chat (MEP-393): the access, on this computer. */
export function accessCardTitle(
  kind: 'screen' | 'apps' | 'terminal',
  label: string,
  toolLabel: string,
): string {
  const what =
    kind === 'terminal'
      ? 'use the terminal on'
      : kind === 'screen'
        ? 'see the screen of'
        : 'operate apps on'

  return `Can I ${what} ${label}? (${toolLabel})`
}

export function notGrantedText(kind: string, toolLabel: string): string {
  return kind === 'terminal'
    ? `${toolLabel} was not approved for this computer, so nothing ran.`
    : `Computer access was not approved for ${toolLabel} on this computer, so nothing ran.`
}

/**
 * The chat approval card (MEP-393): the owner answers in the conversation,
 * never on the Mac. No answer (or a refusal) means the call does not run.
 * The card is the existing authorization-rule wait the clients already draw.
 */
export async function askAccessCard(
  ctx: PreviewToolContext,
  deviceId: string,
  kind: 'screen' | 'apps' | 'terminal',
  toolLabel: string,
  deps: Pick<DeviceToolDeps, 'approve' | 'publish' | 'standing'>,
  label = deviceId,
): Promise<boolean> {
  const line = accessCardTitle(kind, label, toolLabel)

  // The Mac-side elicitation still parks here when the driver asks about an
  // app; this card is the standing-access question, asked before any call.
  const asked = await deps
    .publish(ctx, {
      type: 'tool-input-available',
      toolCallId: `computer-access-${deviceId}-${kind}`,
      toolName: kind === 'terminal' ? 'local_terminal' : 'local_cua',
      input: { title: line, deviceId, access: kind },
    })
    .catch(() => {})
  void asked

  return deps.approve(ctx, {
    message: line,
    meta: { deviceId, access: kind, tool_params: { device: label, access: kind } },
  })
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
  deviceId: string,
  kind: 'screen' | 'apps',
  toolLabel: string,
  deviceLabel: string,
): Promise<{ status: DeviceOutcome; result?: ToolResult }> {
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

    socket.addEventListener('open', () => {
      void (async () => {
        // Standing access (MEP-393): inside what the owner turned on, the call
        // runs without a card. Outside it, park for the chat approval card;
        // no answer, no call.
        const granted = await (deps.standing ?? defaultDeviceToolDeps.standing!)(
          ctx,
          deviceId,
          kind,
        ).catch(() => null)

        if (settled) return
        if (granted === true) {
          socket.send(
            JSON.stringify({
              t: 'call',
              session: ctx.sessionId,
              turn: ctx.turnKey ?? ctx.sessionId,
              ...call,
              computerAccess: kind,
            }),
          )

          return
        }
        const approved = await askAccessCard(
          ctx,
          deviceId,
          kind,
          toolLabel,
          deps,
          deviceLabel,
        ).catch(() => false)

        if (settled || !approved) {
          if (!settled)
            finish('rejected' as DeviceOutcome, toolError(notGrantedText(kind, toolLabel)))

          return
        }
        await (deps.grantConversation ?? defaultDeviceToolDeps.grantConversation!)(
          ctx,
          deviceId,
          kind,
        ).catch(() => {})
        if (settled) return
        socket.send(
          JSON.stringify({
            t: 'call',
            session: ctx.sessionId,
            turn: ctx.turnKey ?? ctx.sessionId,
            ...call,
            computerAccess: kind,
          }),
        )
      })()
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

    const toolCallId = `nuphos-${randomUUID()}`
    const requestedAt = new Date()

    await deps
      .publish(ctx, {
        type: 'tool-input-available',
        toolCallId,
        toolName: tool.name,
        input: args,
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
    const kind = tool.accessKind?.(args) ?? 'apps'
    const deviceLabel =
      (await deps.devices(ctx).catch(() => [] as { deviceId: string; label: string }[])).find(
        (d) => d.deviceId === deviceId,
      )?.label ?? deviceId
    const { status, result } = await dispatch(
      ctx,
      socket,
      await tool.frame(args, ctx),
      deps,
      deviceId,
      kind,
      tool.label,
      deviceLabel,
    )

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

    await deps
      .publish(
        ctx,
        final.isError
          ? {
              type: 'tool-output-error',
              toolCallId,
              errorText: final.content
                .map((part) => (part.type === 'text' ? part.text : ''))
                .join('\n'),
            }
          : { type: 'tool-output-available', toolCallId, output: framesOutput(final) },
      )
      .catch(() => {})

    return final
  }
}
