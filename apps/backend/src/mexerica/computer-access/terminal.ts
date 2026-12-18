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
import { askChatCard } from './access-card'
import { COMPUTER_PAUSED, defaultStopMark } from './standing'
import type { StopMarkRead } from './standing'

import type { LocalExecDevice, LocalExecTurn } from '@/lib/agent/tools-skilled/local-tools'

export type TerminalAccess = 'switch' | 'chat' | 'refused' | 'unconfirmed' | 'paused'

/** The access and the computer's cut mark it was decided at (MEP-1077); no mark from an older app. */
export type TerminalDecision = { access: TerminalAccess; stopMark?: string }

type Standing = 'switch' | 'off' | 'not-manager'

export type TerminalAccessDeps = {
  bySwitch: (turn: LocalExecTurn, device: LocalExecDevice) => Promise<Standing>
  byGrant: (turn: LocalExecTurn, deviceId: string, stopMark?: string) => Promise<boolean>
  ask: (turn: LocalExecTurn, deviceId: string, label: string) => Promise<boolean>
  remember: (turn: LocalExecTurn, deviceId: string, stopMark?: string) => Promise<void>
  /** Undefined from an app before cut marks, null when unconfirmed, or paused there. */
  stopMark: (turn: LocalExecTurn, device: LocalExecDevice) => Promise<StopMarkRead>
}

const defaultDeps: TerminalAccessDeps = {
  bySwitch: async (turn, device) => {
    const row = await getAgentDevice(device.ownerUserId ?? turn.userId, device.deviceId).catch(
      () => null,
    )

    if (!row || !managesComputer(row, turn.userId, turn.teamId)) return 'not-manager'

    return canUseComputerAccess(row, turn.userId, turn.teamId, 'terminal') ? 'switch' : 'off'
  },
  byGrant: (turn, deviceId, stopMark) =>
    hasComputerAccessGrant({
      sessionId: turn.sessionId,
      ownerUserId: turn.userId,
      deviceId,
      kind: 'terminal',
      stopMark,
    }).catch(() => false),
  ask: (turn, deviceId, label) => askTerminalCard(turn, deviceId, label).catch(() => false),
  remember: (turn, deviceId, stopMark) =>
    grantComputerAccessInConversation({
      sessionId: turn.sessionId,
      ownerUserId: turn.userId,
      deviceId,
      kind: 'terminal',
      stopMark,
    }).catch(() => {}),
  stopMark: (turn, device) =>
    defaultStopMark(device.ownerUserId ?? turn.userId, device.deviceId, 'terminal'),
}

export async function terminalAccess(
  turn: LocalExecTurn,
  device: LocalExecDevice,
  deps: TerminalAccessDeps = defaultDeps,
): Promise<TerminalDecision> {
  // Read before any card: a person's stop after this point cuts the request on the computer.
  const read = await deps.stopMark(turn, device).catch(() => null)

  if (read === null) return { access: 'unconfirmed' }
  if (read === COMPUTER_PAUSED) return { access: 'paused' }
  const stopMark = read
  const decided = (access: TerminalAccess): TerminalDecision =>
    stopMark === undefined ? { access } : { access, stopMark }
  const standing = await deps.bySwitch(turn, device)

  // Someone who does not manage the computer cannot grant it, so no card is shown.
  if (standing === 'not-manager') return { access: 'refused' }
  if (standing === 'switch') return decided('switch')
  if (await deps.byGrant(turn, device.deviceId, stopMark)) return decided('chat')
  if (!(await deps.ask(turn, device.deviceId, device.label))) return { access: 'refused' }
  await deps.remember(turn, device.deviceId, stopMark)

  return decided('chat')
}

/** The dock-terminal request marked as approved on the chat card. */
export function withApprovedInChat(command: string): string {
  return withTerminalDecision(command, { access: 'chat' })
}

/** The dock-terminal request carrying the decision: the chat approval and the cut mark. */
export function withTerminalDecision(command: string, decision: TerminalDecision): string {
  if (decision.access !== 'chat' && decision.stopMark === undefined) return command
  try {
    return JSON.stringify({
      ...(JSON.parse(command) as object),
      ...(decision.access === 'chat' ? { approvedInChat: true } : {}),
      ...(decision.stopMark === undefined ? {} : { stopMark: decision.stopMark }),
    })
  } catch {
    return command
  }
}

/** The chat card: answered in the conversation, never on the Mac. */
function askTerminalCard(turn: LocalExecTurn, deviceId: string, label: string): Promise<boolean> {
  return askChatCard(
    {
      userId: turn.userId,
      sessionId: turn.sessionId,
      ...(turn.conversationOwnerUserId
        ? { conversationOwnerUserId: turn.conversationOwnerUserId }
        : {}),
    },
    {
      toolName: 'local_terminal',
      line: `Can I use the terminal on ${label}?`,
      deviceId,
      access: 'terminal',
    },
  )
}
