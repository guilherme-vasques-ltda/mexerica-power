// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  ASKED_IPC,
  CHAT_IPC,
  OPENING_IPC,
  REPLY_IPC,
  isAsked,
  isOpenedChat,
  isPanelReply,
} from '../main/mexerica/skyberga/host-wire.ts'

import type { Asked, OpenedChat, PanelReply } from '../main/mexerica/skyberga/host-wire.ts'

type Ipc = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }
type Listen = <T>(
  check: (v: unknown) => v is T,
  listener: (v: T) => void,
  channel: string,
) => () => void

/** Skyberga's own conversation: the app opens it, and the panel hears its answers. */
export const createChatBridge = (ipc: Ipc, listen: Listen) => ({
  /** At the click, so the pill is on the screen before anything else is asked. */
  opening: () => void ipc.invoke(OPENING_IPC).catch(() => undefined),
  async chat(teamId: string): Promise<OpenedChat> {
    try {
      const value = await ipc.invoke(CHAT_IPC, teamId)

      return isOpenedChat(value) ? value : { refused: 'failed' }
    } catch {
      return { refused: 'bridge' }
    }
  },
  /** From the menu bar or the shortcut, also what was asked before this window was there to hear. */
  onAsked(listener: (asked: Asked) => void) {
    let on = true
    const ask = () =>
      void ipc.invoke(ASKED_IPC).then(
        (asked) => on && isAsked(asked) && listener(asked),
        () => undefined,
      )
    const off = listen((v): v is null => v === null, ask, ASKED_IPC)

    ask()

    return () => {
      on = false
      off()
    }
  },
  onReply: (listener: (reply: PanelReply | null) => void) =>
    listen((v): v is PanelReply | null => v === null || isPanelReply(v), listener, REPLY_IPC),
})
