// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  isLiveCommand,
  isLiveCommandReply,
  isLiveSnapshot,
  isLiveStartReplyFor,
  isVoiceConnectionOffer,
  isVoiceConnectionScope,
  SKYBERGA_LIVE_IPC,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  VoiceConnectionOffer,
  VoiceConnectionScope,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import {
  isLiveCaption,
  SKYBERGA_LIVE_CAPTION_IPC,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import { LIVE_KEY_PROMPT, LIVE_SCREEN_SETTINGS } from './live-key-wire.ts'
import type { createLiveKeyPrompt } from './live-key-prompt.ts'
import type { IpcMain, IpcMainInvokeEvent, WebContents } from 'electron'
import { frameOf } from '../../mexerica/skyberga/ipc.ts'
import type { TrustedFrame } from '../../mexerica/skyberga/ipc.ts'
import type { SessionOwner } from '../../mexerica/skyberga/session-controller.ts'
import type { createLiveController } from './live-controller.ts'

export function registerLiveIpc(
  ipc: Pick<IpcMain, 'handle' | 'removeHandler'>,
  live: ReturnType<typeof createLiveController>,
  trusted: (sender: WebContents) => TrustedFrame | undefined,
  owner: () => SessionOwner | null,
  views: () => readonly WebContents[],
  keyPrompt: ReturnType<typeof createLiveKeyPrompt>,
  keyFrame = trusted,
  openScreenSettings?: () => Promise<void>,
  prepareVoiceConnection?: (scope: VoiceConnectionScope) => Promise<VoiceConnectionOffer | null>,
) {
  const owns = (sender: WebContents, frame: IpcMainInvokeEvent['senderFrame']) => {
    const caller = frameOf(sender, frame, trusted(sender))
    const current = owner()

    return (
      caller &&
      current &&
      caller.userId === current.userId &&
      caller.deviceId === current.deviceId &&
      caller.conversationId === current.conversationId
    )
  }

  ipc.handle(SKYBERGA_LIVE_IPC.getSnapshot, (event, ...args: unknown[]) => {
    const value = live.snapshot()

    return args.length === 0 && owns(event.sender, event.senderFrame) && isLiveSnapshot(value)
      ? value
      : null
  })
  ipc.handle(SKYBERGA_LIVE_IPC.command, async (event, ...args: unknown[]) => {
    const [command] = args

    if (args.length !== 1 || !isLiveCommand(command) || !owns(event.sender, event.senderFrame))
      return { ok: false, error: 'live_policy_denied' }
    try {
      const result = await live.command(command)

      if (
        owns(event.sender, event.senderFrame) &&
        isLiveCommandReply(result) &&
        (command.type !== 'startLive' || isLiveStartReplyFor(command, result))
      )
        return result
    } catch {
      return { ok: false, error: 'live_comm_error' }
    }

    return { ok: false, error: 'live_comm_error' }
  })
  ipc.handle(SKYBERGA_LIVE_IPC.prepareVoiceConnection, async (event, ...args: unknown[]) => {
    if (
      !prepareVoiceConnection ||
      args.length !== 1 ||
      !isVoiceConnectionScope(args[0]) ||
      !owns(event.sender, event.senderFrame)
    )
      return null
    const result = await prepareVoiceConnection(args[0]).catch(() => null)

    return owns(event.sender, event.senderFrame) && isVoiceConnectionOffer(result) ? result : null
  })
  ipc.handle(LIVE_KEY_PROMPT, (event, ...args: unknown[]) => {
    const ownerOf = () => frameOf(event.sender, event.senderFrame, keyFrame(event.sender))
    const initial = ownerOf()

    return args.length === 1 && initial
      ? keyPrompt(
          args[0],
          () => {
            const current = ownerOf()

            return (
              current?.userId === initial.userId &&
              current.deviceId === initial.deviceId &&
              current.conversationId === initial.conversationId
            )
          },
          event.sender,
        )
      : { saved: false }
  })
  ipc.handle(LIVE_SCREEN_SETTINGS, async (event, ...args: unknown[]) => {
    if (args.length === 0 && openScreenSettings && owns(event.sender, event.senderFrame))
      await openScreenSettings().catch(() => undefined)
  })
  const publish = (channel: string, value: unknown) => {
    for (const sender of views()) {
      try {
        if (!sender.isDestroyed() && owns(sender, sender.mainFrame))
          sender.mainFrame.send(channel, value)
      } catch {
        // A frame or its account can disappear between authentication and publication.
      }
    }
  }
  const unsub = live.subscribe((snapshot) => {
    if (isLiveSnapshot(snapshot)) publish(SKYBERGA_LIVE_IPC.snapshot, snapshot)
  })
  const unsubCaption = live.caption.subscribe((caption) => {
    const current = live.snapshot()

    if (
      isLiveCaption(caption) &&
      current?.sessionId === caption.sessionId &&
      current.generation === caption.generation
    )
      publish(SKYBERGA_LIVE_CAPTION_IPC, caption)
  })

  return () => {
    unsub()
    unsubCaption()
    ipc.removeHandler(LIVE_KEY_PROMPT)
    ipc.removeHandler(LIVE_SCREEN_SETTINGS)
    ipc.removeHandler(SKYBERGA_LIVE_IPC.getSnapshot)
    ipc.removeHandler(SKYBERGA_LIVE_IPC.command)
    ipc.removeHandler(SKYBERGA_LIVE_IPC.prepareVoiceConnection)
    live.dispose()
  }
}
