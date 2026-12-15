// `local_browser`'s fill_totp (MEP-804): asks the owner's Desktop to enter a one-time code from
// a Vault login into one of the conversation's tabs. The call names only the tab: never a
// script, a file, a field, a site, a login or a value. The person approves it on their computer
// and the code is computed and written there; this side only ever sees a status.
//
// The call rides the browser stream but needs its own capability, localBrowserTotp: a computer
// running only `mexerica agent` (CLI), an older Desktop or one without the protected flow never
// announces it, and the stream is refused before anything is sent. Every answer that is not
// exactly a known status becomes `unavailable`, so nothing else from the device reaches the model.
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import {
  createDeviceToolHandler,
  defaultDeviceToolDeps,
} from '@/lib/claude-code-preview/preview-tools/device-tool'
import { toolError } from '@/lib/mcp/protocol'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type {
  DeviceTool,
  DeviceToolDeps,
} from '@/lib/claude-code-preview/preview-tools/device-tool'
import type { ToolResult } from '@/lib/mcp/protocol'

export const FILL_TOTP_STATUSES = [
  'filled',
  'denied',
  'expired',
  'unavailable',
  'manual_required',
] as const
export type FillTotpStatus = (typeof FILL_TOTP_STATUSES)[number]

/** `device` only routes the call, as for every local_browser action. */
const ARG_KEYS = new Set(['action', 'tab', 'device'])

/** Why these arguments cannot make a fill_totp call, if they cannot. */
export function fillTotpProblem(args: Record<string, unknown>): string | undefined {
  if (Object.keys(args).some((key) => !ARG_KEYS.has(key)))
    return 'fill_totp takes only tab: never a script, file path, selector, site, login or code.'
  const { tab, device } = args

  if (typeof tab !== 'number' || !Number.isSafeInteger(tab) || tab <= 0)
    return 'tab is required; list the open tabs with action "tabs".'

  return device === undefined || typeof device === 'string' ? undefined : 'device must be a string.'
}

/** The browser stream, refused by the tunnel unless the computer announced localBrowserTotp. */
export const connectNeedingTotp: DeviceToolDeps['connect'] = (ctx, deviceId, owner, purpose) =>
  new DeviceRuntimeSocket(
    {
      userId: owner,
      actorId: ctx.userId,
      deviceId,
      teamId: ctx.teamId,
      purpose,
      alsoNeeds: 'localBrowserTotp',
    },
    { bus: tunnelBus(), presence: runtimePresenceStore() },
  )

const MANUAL =
  'This computer cannot enter one-time codes from the Vault: the person types the code themselves.'

const fillTotpTool: DeviceTool = {
  name: 'local_browser',
  label: 'local_browser',
  purpose: 'browser',
  invalid: fillTotpProblem,
  frame: (args, ctx) => ({ action: 'fill_totp', team: ctx.teamId, tab: args.tab }),
  // Recorded by its tab only.
  audit: (args) => `[browser] fill_totp tab=${String(args.tab)}`,
  errorReason: 'browser_error',
  noDevice:
    'No local device is usable in this conversation: Mexerica Desktop must be open and signed in on the selected computer. Ask the person to type the code themselves.',
  unsupported: MANUAL,
}

/** The device's answer as a status, when it is exactly `{"status": <known>}` in one text part. */
export function deviceStatus(result: ToolResult | undefined): FillTotpStatus {
  const [part, ...rest] = result?.content ?? []

  if (!result || result.isError || rest.length > 0 || part?.type !== 'text') return 'unavailable'
  try {
    const parsed = JSON.parse(part.text) as unknown

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'unavailable'
    const keys = Object.keys(parsed)
    const { status } = parsed as { status?: unknown }

    return keys.length === 1 && (FILL_TOTP_STATUSES as readonly unknown[]).includes(status)
      ? (status as FillTotpStatus)
      : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

/** The status for how the device call ended: only a result frame can say it filled. */
function statusFor(outcome: string, result: ToolResult | undefined): FillTotpStatus {
  if (outcome === 'ok') return deviceStatus(result)
  if (outcome === 'timeout') return 'expired'

  return outcome === 'rejected' ? 'denied' : 'manual_required'
}

export const statusResult = (status: FillTotpStatus): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify({ status }) }],
})

/**
 * Runs one fill_totp call. The routing errors before a device is reached (no device, several
 * devices, not a member) come back as they are; once the device stream opened, the answer, the
 * stored frames and the model's result are a status and nothing more.
 */
export function createFillTotpHandler(
  ctx: PreviewToolContext,
  deps: DeviceToolDeps = defaultDeviceToolDeps,
  connect: DeviceToolDeps['connect'] = connectNeedingTotp,
) {
  return async (args: Record<string, unknown>): Promise<ToolResult> => {
    const problem = fillTotpProblem(args)

    if (problem) return toolError(problem)
    let outcome: string | undefined
    // The stored frame says what the model gets: a status, whatever the device answered.
    const published = (frame: Record<string, unknown>) => {
      const answer =
        frame.type === 'tool-output-available' && Array.isArray(frame.output)
          ? ({ content: frame.output as unknown[] } as ToolResult)
          : undefined

      return {
        type: 'tool-output-available',
        toolCallId: frame.toolCallId,
        output: statusResult(statusFor(outcome ?? 'error', answer)).content,
      }
    }
    const handler = createDeviceToolHandler(ctx, fillTotpTool, {
      ...deps,
      connect,
      audit: async (entry) => {
        if (entry.finishedAt) outcome = entry.outcome
        await deps.audit(entry)
      },
      publish: (c, frame) =>
        deps.publish(
          c,
          frame.type === 'tool-output-available' || frame.type === 'tool-output-error'
            ? published(frame)
            : frame,
        ),
    })
    const raw = await handler(args)

    return outcome === undefined ? raw : statusResult(statusFor(outcome, raw))
  }
}
