// Wraps the `local_cua` device tool with the server half of the guard (MEP-712).
import { config } from '@/config'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'

import {
  createDeviceToolHandler,
  resolveDevice,
} from '@/lib/claude-code-preview/preview-tools/device-tool'
import { toolError } from '@/lib/mcp/protocol'

import { nativeCuaCapability } from './native-cua'
import { cuaFrameExtras, deviceGuardRefusal, serverCuaRefusal } from './cua-guard'

import type { NativeCuaCapability } from './native-cua'
import type { CuaArgs } from './cua-guard'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type {
  DeviceTool,
  DeviceToolDeps,
} from '@/lib/claude-code-preview/preview-tools/device-tool'
import type { ToolResult } from '@/lib/mcp/protocol'

export type CuaPolicyDeps = {
  allowedApps: () => readonly string[]
  /** Whether that computer reports it enforces the allowed apps itself. */
  guarded: (target: { deviceId: string; ownerUserId: string }) => Promise<boolean>
  native?: (
    target: { deviceId: string; ownerUserId: string },
    capability: NativeCuaCapability,
  ) => Promise<boolean>
}

export const defaultCuaPolicy: CuaPolicyDeps = {
  native: async ({ deviceId, ownerUserId }, capability) =>
    (await runtimePresenceStore().get(ownerUserId, deviceId))?.status?.[capability] === true,
  allowedApps: () => config.mexericaComputerUse.allowedApps,
  guarded: async ({ deviceId, ownerUserId }) =>
    (await runtimePresenceStore().get(ownerUserId, deviceId))?.status?.localCuaGuard === true,
}

export function guardedCuaTool(tool: DeviceTool, policy: CuaPolicyDeps): DeviceTool {
  return {
    ...tool,
    available: async (raw, target) => {
      const capability = nativeCuaCapability(raw.tool)

      if (!capability) return undefined

      return (await policy.native?.(target, capability).catch(() => false))
        ? undefined
        : 'This device does not currently have the requested native Computer Use capability.'
    },
    invalid: (raw) => tool.invalid(raw) ?? serverCuaRefusal(raw as CuaArgs, policy.allowedApps()),
    frame: async (raw, ctx) => ({
      ...(await tool.frame(raw, ctx)),
      ...cuaFrameExtras(policy.allowedApps()),
    }),
  }
}

/**
 * The `local_cua` handler with the guard: with allowed apps on, a call goes only
 * to a computer that reports it enforces them; an older one could not hold to them.
 */
export function guardedCuaHandler(
  ctx: PreviewToolContext,
  tool: DeviceTool,
  deps: DeviceToolDeps,
  policy: CuaPolicyDeps,
) {
  const handler = createDeviceToolHandler(ctx, guardedCuaTool(tool, policy), deps)

  return async (args: Record<string, unknown>): Promise<ToolResult> => {
    const allowed = policy.allowedApps()

    if (!allowed.length || args.tool === 'chrome_stop') return handler(args)
    const device = typeof args.device === 'string' ? args.device : undefined
    const deviceId = await resolveDevice(ctx, tool, device, deps)

    if (typeof deviceId !== 'string') return deviceId
    const ownerUserId = await deps.owner(ctx, deviceId)

    if (!ownerUserId) return toolError('This device is not available to you.')
    const refusal = await deviceGuardRefusal(args as CuaArgs, allowed, () =>
      policy.guarded({ deviceId, ownerUserId }),
    )

    return refusal ? toolError(refusal) : handler(args)
  }
}
