// The standing-access gate in front of a device-tool call (MEP-393): inside
// what the owner turned on, the call runs without a card; outside it, park
// for the chat approval card, and no answer means no call. Lives here so the
// device tool file stays within its size limit.
import { askAccessCard, notGrantedText } from './access-card'
import { defaultGrantConversation, defaultStandingAccess } from './standing'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

export type GateDeps = {
  standing?: (
    ctx: PreviewToolContext,
    deviceId: string,
    kind?: 'screen' | 'apps',
  ) => Promise<boolean | null>
  grantConversation?: (
    ctx: PreviewToolContext,
    deviceId: string,
    kind: 'screen' | 'apps',
  ) => Promise<void>
  approve: (
    ctx: PreviewToolContext,
    request: { message: string; meta: Record<string, unknown> },
  ) => Promise<boolean>
  publish: (ctx: PreviewToolContext, frame: Record<string, unknown>) => Promise<void>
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
  kind: 'screen' | 'apps'
  toolLabel: string
  deviceLabel: string
  isSettled: () => boolean
}): Promise<{ approved: boolean; refusal?: ToolResult }> {
  const { ctx, deps, socket, call, deviceId, kind, toolLabel, deviceLabel, isSettled } = args
  const standing = deps.standing ?? defaultStandingAccess
  const granted = await standing(ctx, deviceId, kind).catch(() => null)

  if (isSettled()) return { approved: false }
  if (granted !== true) {
    const approved = await askAccessCard(ctx, deviceId, kind, toolLabel, deps, deviceLabel).catch(
      () => false,
    )

    if (isSettled() || !approved) return { approved: false }

    await (deps.grantConversation ?? defaultGrantConversation)(ctx, deviceId, kind).catch(() => {})
    if (isSettled()) return { approved: false }
  }
  socket.send(
    JSON.stringify({
      t: 'call',
      session: ctx.sessionId,
      turn: ctx.turnKey ?? ctx.sessionId,
      ...call,
      computerAccess: kind,
    }),
  )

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
  args: Omit<Parameters<typeof sendGatedCall>[0], 'socket'> & { onRefused: () => void },
): void {
  socket.addEventListener('open', () => {
    void sendGatedCall({ ...args, socket }).then(({ approved }) => {
      if (!approved && !args.isSettled()) args.onRefused()
    })
  })
}

export type GateArgs = {
  deviceId: string
  kind: 'screen' | 'apps'
  toolLabel: string
  deviceLabel: string
}

export type StandingCheck = (
  ctx: PreviewToolContext,
  deviceId: string,
  kind?: 'screen' | 'apps',
) => Promise<boolean | null>
export type GrantRemember = (
  ctx: PreviewToolContext,
  deviceId: string,
  kind: 'screen' | 'apps',
) => Promise<void>
