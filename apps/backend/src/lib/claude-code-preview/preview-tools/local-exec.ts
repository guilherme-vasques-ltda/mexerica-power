// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// `local_exec` needs to know, per conversation, which devices are currently
// selected AND online AND opted in — that set changes turn to turn (a device
// can go offline mid-conversation), so it's resolved fresh on every MCP
// tools-list/call rather than baked into a static module like the other
// local tools. It is relayed to the owner's device, so unlike those tools it
// does not depend on the sending client's `localTools` capability.
import { nestedAllowed } from '@/mexerica/sandbox-nested/command'
import { wakeBox } from '@/lib/agent/devices/box-instabox'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { requireCommandManager, requireShellAccess } from '@/lib/agent/devices/manage-access'
import { createLocalDownloadTool } from '@/lib/agent/tools-skilled/local-download'
import { createLocalTerminalTool } from '@/lib/agent/tools-skilled/local-terminal'
import { createLocalExecTool } from '@/lib/agent/tools-skilled/local-tools'
import { createLocalUploadTool } from '@/lib/agent/tools-skilled/local-upload'
import { createVaultTools } from '@/lib/agent/tools-skilled/local-vault'
import { commandApproval, gateComputerTools } from '@/mexerica/computer-access/command-approval'
import { agentOnlyComputer } from '@/mexerica/managed-browser/policy'
import { reachableComputers } from '@/mexerica/vault-openings/turn'
import { getAgentCredentialOptions } from '@/routes/agent/credential-options'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { toolModuleFromAiSdkTools } from './ai-sdk-adapter'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { ShellPurpose } from '@/lib/agent/devices/manage-access'
import type { LocalExecDevice } from '@/lib/agent/tools-skilled/local-tools'
import type { AgentRef } from '@/lib/agents/identity'

/** `box`: a Nuphos computer, whose screen nobody sits at. */
export type AvailableDevice = LocalExecDevice & { box?: boolean }

/** What the conversation selected, and the computers there are to select from. */
async function deviceSelection(ctx: PreviewToolContext) {
  const userId = ctx.conversationOwnerUserId ?? ctx.userId
  const agent: AgentRef = {
    userId,
    sessionId: ctx.sessionId,
    ...(ctx.conversationOwnerUserId
      ? { conversationOwnerUserId: ctx.conversationOwnerUserId }
      : {}),
  }

  return Promise.all([
    getAgentCredentialAccess(agent, ctx.teamId),
    getAgentCredentialOptions(ctx.teamId, userId),
  ])
}

/** Only computers the conversation's owner may open this shell on are offered. */
export async function resolveAvailableLocalExecDevices(
  ctx: PreviewToolContext,
  purpose: ShellPurpose = 'exec',
  selection: ReturnType<typeof deviceSelection> = deviceSelection(ctx),
  includeNested = false,
): Promise<AvailableDevice[]> {
  const userId = ctx.conversationOwnerUserId ?? ctx.userId
  const [access, options] = await selection
  const selected = new Set(access.deviceIds)
  const nested = includeNested && purpose === 'exec'
  const authorize = nested ? requireCommandManager : requireShellAccess

  // Sharing delegates this conversation's selected devices, not computer-wide access.
  const devices = await Promise.all(
    options.devices
      .filter((device) => selected.has(device.deviceId))
      .map(async (device): Promise<AvailableDevice | null> => {
        if (!device.available && !device.box?.ready && !(nested && device.box)) return null
        // A device removed or unshared since the list was read is just not offered.
        const target = await authorize(userId, ctx.teamId, device.deviceId, purpose).catch(
          () => null,
        )

        if (!target) return null
        // Stock has no provider sandboxId. A live broker can accept an isolated
        // command even when the conversation cannot use the host shell.
        const isolated = nested && nestedAllowed(target)

        if (!isolated && (!target.allowLocalExec || agentOnlyComputer(target))) return null
        if (!device.available && isolated) {
          const presence = await runtimePresenceStore().get(target.userId, device.deviceId)

          if (presence?.status?.localExec !== true) return null
        }
        if (!device.available && !isolated && !device.box?.ready) return null
        // Only a computer whose runtime can open a terminal is offered one; a Box's cannot.
        if (purpose === 'terminal') {
          const presence = await runtimePresenceStore().get(target.userId, device.deviceId)

          if (presence?.status?.localTerminal !== true) return null
        }

        return {
          deviceId: device.deviceId,
          label: device.label,
          ownerUserId: target.userId,
          ...(device.box ? { box: true } : {}),
          ...(!device.available && !isolated
            ? {
                wake: async () => {
                  const current = await requireShellAccess(
                    userId,
                    ctx.teamId,
                    device.deviceId,
                    purpose,
                  )

                  return current.allowLocalExec && wakeBox(current.userId, current.deviceId)
                },
              }
            : {}),
        }
      }),
  )

  return reachableComputers(
    ctx,
    devices.filter((device): device is LocalExecDevice => device !== null),
  )
}

export async function localExecToolModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  // One reading for both lists; each still asks who may open that shell on each computer.
  const selection = deviceSelection(ctx)
  // A terminal may open where commands may not: on a Box its owner lets users open one on.
  const [devices, terminals] = await Promise.all([
    resolveAvailableLocalExecDevices(ctx, 'exec', selection),
    resolveAvailableLocalExecDevices(ctx, 'terminal', selection),
  ])
  const turn = {
    userId: ctx.userId,
    conversationOwnerUserId: ctx.conversationOwnerUserId,
    teamId: ctx.teamId,
    sessionId: ctx.sessionId,
    origin: ctx.turnOrigin ?? 'user',
  }

  return toolModuleFromAiSdkTools(
    gateComputerTools(
      {
        local_upload: createLocalUploadTool(devices, turn),
        local_download: createLocalDownloadTool(devices, turn),
        local_terminal: createLocalTerminalTool(terminals, turn),
        local_exec: createLocalExecTool(devices, turn),
        ...createVaultTools(devices, turn),
      },
      (name) => (name === 'local_terminal' ? terminals : devices),
      commandApproval(
        {
          ...turn,
          ...(ctx.turnKey ? { turnKey: ctx.turnKey } : {}),
          locale: ctx.locale,
          human: ctx.turnHuman === true,
          allowReflection:
            ctx.turnHuman === true && (!ctx.callerTurnKey || ctx.callerTurnKey === ctx.turnKey),
        },
        ctx.agentRuntime,
      ),
    ),
  )
}
