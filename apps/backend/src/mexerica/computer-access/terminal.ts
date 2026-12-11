// Standing terminal access (MEP-393): a terminal call runs without a card only inside
// what the owner turned on for this computer; anything else parks for the chat card,
// and no answer means no command. The answer travels with the request so the Mac,
// which checks every call, lets this one through.
import { canUseComputerAccess, managesComputer } from '@/lib/agent/devices/computer-access'
import {
  grantComputerAccessInConversation,
  hasComputerAccessGrant,
} from '@/lib/agent/devices/computer-access-grants'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'
import { awaitDecisionOnce } from '@/lib/claude-code-preview/preview-tools/decision-wait'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

import type { LocalExecDevice, LocalExecTurn } from '@/lib/agent/tools-skilled/local-tools'

export type TerminalAccess = 'switch' | 'chat' | 'refused'

type Standing = 'switch' | 'off' | 'not-manager'

export type TerminalAccessDeps = {
  bySwitch: (turn: LocalExecTurn, device: LocalExecDevice) => Promise<Standing>
  byGrant: (turn: LocalExecTurn, deviceId: string) => Promise<boolean>
  ask: (turn: LocalExecTurn, deviceId: string, label: string) => Promise<boolean>
  remember: (turn: LocalExecTurn, deviceId: string) => Promise<void>
}

const defaultDeps: TerminalAccessDeps = {
  bySwitch: async (turn, device) => {
    const row = await getAgentDevice(device.ownerUserId ?? turn.userId, device.deviceId).catch(
      () => null,
    )

    if (!row || !managesComputer(row, turn.userId, turn.teamId)) return 'not-manager'

    return canUseComputerAccess(row, turn.userId, turn.teamId, 'terminal') ? 'switch' : 'off'
  },
  byGrant: (turn, deviceId) =>
    hasComputerAccessGrant({
      sessionId: turn.sessionId,
      ownerUserId: turn.userId,
      deviceId,
      kind: 'terminal',
    }).catch(() => false),
  ask: (turn, deviceId, label) => askTerminalCard(turn, deviceId, label).catch(() => false),
  remember: (turn, deviceId) =>
    grantComputerAccessInConversation({
      sessionId: turn.sessionId,
      ownerUserId: turn.userId,
      deviceId,
      kind: 'terminal',
    }).catch(() => {}),
}

export async function terminalAccess(
  turn: LocalExecTurn,
  device: LocalExecDevice,
  deps: TerminalAccessDeps = defaultDeps,
): Promise<TerminalAccess> {
  const standing = await deps.bySwitch(turn, device)

  // Someone who does not manage the computer cannot grant it, so no card is shown.
  if (standing === 'not-manager') return 'refused'
  if (standing === 'switch') return 'switch'
  if (await deps.byGrant(turn, device.deviceId)) return 'chat'
  if (!(await deps.ask(turn, device.deviceId, device.label))) return 'refused'
  await deps.remember(turn, device.deviceId)

  return 'chat'
}

/** The dock-terminal request marked as approved on the chat card. */
export function withApprovedInChat(command: string): string {
  try {
    return JSON.stringify({ ...(JSON.parse(command) as object), approvedInChat: true })
  } catch {
    return command
  }
}

/** The chat card: answered in the conversation, never on the Mac. */
async function askTerminalCard(
  turn: LocalExecTurn,
  deviceId: string,
  label: string,
): Promise<boolean> {
  const toolCallId = `computer-access-${deviceId}-terminal`
  const line = `Can I use the terminal on ${label}?`
  const ctx = {
    userId: turn.userId,
    sessionId: turn.sessionId,
    ...(turn.conversationOwnerUserId
      ? { conversationOwnerUserId: turn.conversationOwnerUserId }
      : {}),
  }

  await publishPreviewFrame(ctx, {
    type: 'tool-input-available',
    toolCallId,
    toolName: 'local_terminal',
    input: { title: line, deviceId, access: 'terminal' },
  }).catch(() => {})
  await registerPreviewWait({
    userId: turn.userId,
    sessionId: turn.sessionId,
    waitId: toolCallId,
    kind: 'authorization-rule',
  })
  await publishPreviewFrame(ctx, { type: 'tool-approval-request', approvalId: toolCallId }).catch(
    () => {},
  )
  const outcome = await awaitDecisionOnce({
    userId: turn.userId,
    sessionId: turn.sessionId,
    waitId: toolCallId,
    kind: 'authorization-rule',
    timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
  })
  const approved = outcome.status === 'decided' && outcome.decision.payload.decision === 'approved'

  await publishPreviewFrame(
    ctx,
    approved
      ? { type: 'tool-output-available', toolCallId, output: { approved } }
      : { type: 'tool-output-error', toolCallId, errorText: 'Not approved' },
  ).catch(() => {})

  return approved
}
