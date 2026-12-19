// The standing-access gate in front of a device-tool call (MEP-393): inside
// what the owner turned on, the call runs without a card; outside it, park
// for the chat approval card, and no answer means no call. Lives here so the
// device tool file stays within its size limit.
import { askAccessCard, notGrantedText } from './access-card'
import type { AccessCardFn } from './access-card'
import { ownBotSkipsAppCard } from './app-cards'
import {
  COMPUTER_PAUSED,
  COMPUTER_PAUSED_TEXT,
  defaultGrantConversation,
  defaultStandingAccess,
  defaultStopMark,
  STOP_MARK_UNCONFIRMED,
} from './standing'
import type { StopMarkRead } from './standing'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import { toolError } from '@/lib/mcp/protocol'
import type { ToolResult } from '@/lib/mcp/protocol'

export type GateDeps = {
  standing?: (
    ctx: PreviewToolContext,
    deviceId: string,
    kind?: 'screen' | 'apps',
    stopMark?: string,
  ) => Promise<boolean | 'chat' | null>
  grantConversation?: (
    ctx: PreviewToolContext,
    deviceId: string,
    kind: 'screen' | 'apps',
    stopMark?: string,
  ) => Promise<void>
  /**
   * The computer's current cut mark for the kind (MEP-1077): undefined from an app before cut
   * marks, null when it cannot be confirmed. Absent reads the presence.
   */
  stopMark?: (
    ownerUserId: string,
    deviceId: string,
    kind: 'screen' | 'apps',
  ) => Promise<StopMarkRead>
  /** The chat card for access that is not switched on; absent uses the real wait. */
  card?: AccessCardFn
}

export type GateSocket = {
  send: (data: string) => void
}

/** Sends the call once access is settled; false when the owner did not approve. */
export async function sendGatedCall(args: {
  ctx: PreviewToolContext
  deps: GateDeps
  socket: GateSocket
  call: Record<string, unknown>
  deviceId: string
  kind: 'screen' | 'apps' | undefined
  toolLabel: string
  deviceLabel: string
  isSettled: () => boolean
  /** The computer's transport owner, whose presence carries its cut marks. */
  ownerUserId?: string
}): Promise<{ approved: boolean; refusal?: ToolResult }> {
  const { ctx, deps, socket, call, deviceId, kind, toolLabel, deviceLabel, isSettled } = args
  const send = (extra: Record<string, unknown>) => {
    socket.send(
      JSON.stringify({
        t: 'call',
        session: ctx.sessionId,
        turn: ctx.turnKey ?? ctx.sessionId,
        ...call,
        ...extra,
      }),
    )
  }

  // A tool that drives no screen or app (a dock browser tab) is not gated.
  if (!kind) {
    send({})

    return { approved: true }
  }
  // Read before any card: a person's stop after this point cuts the call on the computer.
  const read = args.ownerUserId
    ? await (deps.stopMark ?? defaultStopMark)(args.ownerUserId, deviceId, kind).catch(() => null)
    : null

  if (read === null) return { approved: false, refusal: toolError(STOP_MARK_UNCONFIRMED) }
  if (read === COMPUTER_PAUSED) return { approved: false, refusal: toolError(COMPUTER_PAUSED_TEXT) }
  const stopMark = read
  const standing = deps.standing ?? defaultStandingAccess
  const granted = await standing(ctx, deviceId, kind, stopMark).catch(() => null)

  // Null: the actor does not manage this computer, so nobody here may grant it.
  if (isSettled() || granted === null) return { approved: false }
  if (granted !== true && granted !== 'chat') {
    const card = deps.card ?? ((a: Parameters<AccessCardFn>[0]) => askAccessCard(a))
    const approved = await card({ ctx, deviceId, kind, toolLabel, label: deviceLabel }).catch(
      () => false,
    )

    if (isSettled() || !approved) return { approved: false }

    await (deps.grantConversation ?? defaultGrantConversation)(ctx, deviceId, kind, stopMark).catch(
      () => {},
    )
    if (isSettled()) return { approved: false }
  }
  send({
    computerAccess: kind,
    ...(stopMark === undefined ? {} : { stopMark }),
    // Not the computer's own switch: the Mac lets it through only for this call.
    ...(granted === true ? {} : { approvedInChat: true }),
  })

  return { approved: true }
}

export { notGrantedText }

/** The device's label as the card shows it, or its id when unnamed. */
export async function labelOf(
  devices: (ctx: PreviewToolContext) => Promise<{ deviceId: string; label: string }[]>,
  ctx: PreviewToolContext,
  deviceId: string,
): Promise<string> {
  const list = await devices(ctx).catch(() => [] as { deviceId: string; label: string }[])

  return list.find((d) => d.deviceId === deviceId)?.label ?? deviceId
}

export type GateSocketLike = GateSocket & {
  addEventListener: (type: string, listener: () => void) => void
}

/** Stops a socket call at the standing-access gate, then sends it when settled. */
export function installGate(
  socket: GateSocketLike,
  args: Omit<Parameters<typeof sendGatedCall>[0], 'socket'> & {
    onRefused: (refusal?: ToolResult) => void
  },
): void {
  socket.addEventListener('open', () => {
    void sendGatedCall({ ...args, socket }).then(({ approved, refusal }) => {
      if (!approved && !args.isSettled()) args.onRefused(refusal)
    })
  })
}

export type GateArgs = {
  deviceId: string
  kind: 'screen' | 'apps' | undefined
  toolLabel: string
  deviceLabel: string
}

export type StandingCheck = (
  ctx: PreviewToolContext,
  deviceId: string,
  kind?: 'screen' | 'apps',
  stopMark?: string,
) => Promise<boolean | 'chat' | null>
export type GrantRemember = (
  ctx: PreviewToolContext,
  deviceId: string,
  kind: 'screen' | 'apps',
  stopMark?: string,
) => Promise<void>

/** The device tool's defaults for the standing check and the remembered yes. */
export const gateDefaults = {
  standing: defaultStandingAccess,
  grantConversation: defaultGrantConversation,
  stopMark: defaultStopMark,
  skipAppCard: ownBotSkipsAppCard,
}
