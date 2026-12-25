// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { IpcMain, IpcMainInvokeEvent, WebContents, WebFrameMain } from 'electron'

import {
  SKYBERGA_IPC,
  SKYBERGA_POINT_IPC,
  isCommandReply,
  isPointPinCommand,
  isPointPinResult,
  isPointReplyCommand,
  isPointReplyResult,
  isSessionCommand,
  isSessionSnapshot,
} from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  CommandReply,
  PointPinResult,
  PointReplyResult,
  SessionSnapshot,
  SessionCommand,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

import { pointReplyFailure } from './point-reply.ts'
import type { SessionOwner, SkybergaSessionController } from './session-controller.ts'

export type TrustedFrame = {
  /** Exact application document URL, provisioned in main. */
  url: string
  owner: () => SessionOwner | null
  approvalFocused: (ticketId: string) => boolean
  /** Without that focus: whether the person has just clicked on the panel with a real button. */
  personPressed?: (ticketId: string) => Promise<boolean>
  /** Optional check for account changes, navigation and window disposal. */
  active?: () => boolean
  permit?: (command: SessionCommand, owner: SessionOwner) => boolean | Promise<boolean>
}
type InvokeEvent = Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>
type Ipc = Pick<IpcMain, 'handle' | 'removeHandler'>

const refuse = (error: 'policy_denied' | 'invalid_command' | 'comm_error'): CommandReply => ({
  ok: false,
  error,
})

function isTrusted(
  sender: WebContents,
  frame: WebFrameMain | null,
  trusted: TrustedFrame | undefined,
): trusted is TrustedFrame {
  return (
    trusted !== undefined &&
    !sender.isDestroyed() &&
    frame !== null &&
    sender.mainFrame === frame &&
    trusted.url === frame.url &&
    frame.url !== '' &&
    (!trusted.active || trusted.active())
  )
}

export function frameOf(
  sender: WebContents,
  frame: WebFrameMain | null,
  trusted: TrustedFrame | undefined,
) {
  return isTrusted(sender, frame, trusted) ? trusted.owner() : null
}

/** Main alone controls the allowlist. Revalidate it for both invocations and pushes. */
export function registerSkybergaIpc(
  ipc: Ipc,
  controller: SkybergaSessionController,
  getTrustedFrame: (sender: WebContents) => TrustedFrame | undefined,
): () => void {
  const receivers = new Map<WebContents, WebFrameMain>()
  /** The session each page was last told of. */
  const told = new WeakMap<WebContents, string>()

  function auth(event: InvokeEvent) {
    const { sender, senderFrame } = event
    const trusted = getTrustedFrame(sender)
    const owner = frameOf(sender, senderFrame, trusted)

    if (!owner || !senderFrame || !trusted) return null
    if (!receivers.has(sender)) sender.once('destroyed', () => receivers.delete(sender))
    receivers.set(sender, senderFrame)

    return { owner, trusted }
  }

  ipc.handle(SKYBERGA_IPC.getSnapshot, (event, ...args: unknown[]): SessionSnapshot | null => {
    try {
      if (args.length) return null
      const info = auth(event)
      const snapshot = info ? controller.snapshot(info.owner) : null

      return isSessionSnapshot(snapshot) ? snapshot : null
    } catch {
      return null
    }
  })
  ipc.handle(SKYBERGA_IPC.command, async (event, ...args: unknown[]): Promise<CommandReply> => {
    try {
      const info = auth(event)

      if (!info) return refuse('policy_denied')
      if (args.length !== 1 || !isSessionCommand(args[0])) return refuse('invalid_command')
      const command = args[0]

      if (
        info.trusted.permit &&
        (!(await info.trusted.permit(command, info.owner)) || !stillAuthorized(event, info.owner))
      )
        return refuse('policy_denied')
      if (
        command.type === 'respondApproval' &&
        command.decision === 'approve' &&
        !info.trusted.approvalFocused(command.ticketId) &&
        (!(await info.trusted.personPressed?.(command.ticketId)) ||
          !stillAuthorized(event, info.owner))
      )
        return refuse('policy_denied')
      const reply = await controller.command(info.owner, command)
      const current = frameOf(event.sender, event.senderFrame, getTrustedFrame(event.sender))

      if (
        !current ||
        current.deviceId !== info.owner.deviceId ||
        current.userId !== info.owner.userId ||
        current.conversationId !== info.owner.conversationId
      )
        return refuse('policy_denied')

      return isCommandReply(reply) ? reply : refuse('comm_error')
    } catch {
      return refuse('comm_error')
    }
  })
  function stillAuthorized(event: InvokeEvent, previous: SessionOwner) {
    const current = frameOf(event.sender, event.senderFrame, getTrustedFrame(event.sender))

    return (
      !!current &&
      current.deviceId === previous.deviceId &&
      current.userId === previous.userId &&
      current.conversationId === previous.conversationId
    )
  }

  ipc.handle(
    SKYBERGA_POINT_IPC.pins,
    async (event, ...args: unknown[]): Promise<PointPinResult> => {
      try {
        const info = auth(event)

        if (!info) return refuse('policy_denied')
        if (args.length !== 1 || !isPointPinCommand(args[0])) return refuse('invalid_command')
        const remainsAuthorized = () => stillAuthorized(event, info.owner)
        const result = await controller.pointPins(info.owner, args[0], remainsAuthorized)

        return !remainsAuthorized()
          ? refuse('policy_denied')
          : isPointPinResult(result)
            ? result
            : refuse('comm_error')
      } catch {
        return refuse('comm_error')
      }
    },
  )

  ipc.handle(
    SKYBERGA_POINT_IPC.reply,
    async (event, ...args: unknown[]): Promise<PointReplyResult | null> => {
      if (args.length !== 1 || !isPointReplyCommand(args[0])) return null
      const command = args[0]

      try {
        const info = auth(event)

        if (!info) return pointReplyFailure(command, 'policy_denied')
        const remainsAuthorized = () => stillAuthorized(event, info.owner)
        const result = await controller.pointReply(info.owner, command, remainsAuthorized)

        return !remainsAuthorized()
          ? pointReplyFailure(command, 'policy_denied')
          : isPointReplyResult(result)
            ? result
            : pointReplyFailure(command, 'comm_error')
      } catch {
        return pointReplyFailure(command, 'comm_error')
      }
    },
  )

  const off = controller.subscribe((snapshot) => {
    if (!isSessionSnapshot(snapshot)) return
    for (const [sender, frame] of receivers) {
      try {
        const trusted = getTrustedFrame(sender)
        const owner = frameOf(sender, frame, trusted)
        // Leaving the conversation ends its session, and the page that showed it hears the end.
        const left =
          snapshot.state === 'stopped' &&
          told.get(sender) === snapshot.sessionId &&
          isTrusted(sender, frame, trusted)

        if (left || (owner && controller.owns(owner))) {
          told.set(sender, snapshot.sessionId)
          frame.send(SKYBERGA_IPC.snapshot, snapshot)
        }
        if (!owner) receivers.delete(sender)
      } catch {
        receivers.delete(sender)
      }
    }
  })

  return () => {
    off()
    receivers.clear()
    ipc.removeHandler(SKYBERGA_IPC.getSnapshot)
    ipc.removeHandler(SKYBERGA_IPC.command)
    ipc.removeHandler(SKYBERGA_POINT_IPC.pins)
    ipc.removeHandler(SKYBERGA_POINT_IPC.reply)
  }
}
