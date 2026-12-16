import { describeDevices, pickDevice } from '@/lib/agent/tools-skilled/local-tools'
import { toolError } from '@/lib/mcp/protocol'
import { assertConversationSendable } from '@/routes/agent/team-scope'

import type { PreviewToolContext } from '../preview-tool-context'
import type { DeviceTool, DeviceToolDeps } from './device-tool'
import type { ToolResult } from '@/lib/mcp/protocol'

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
