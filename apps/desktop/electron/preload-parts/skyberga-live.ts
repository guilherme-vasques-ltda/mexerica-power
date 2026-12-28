// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  isLiveProvider,
  isLiveCommand,
  isLiveCommandReply,
  isLiveSnapshot,
  isLiveStartReplyFor,
  isVoiceConnectionOffer,
  isVoiceConnectionScope,
  SKYBERGA_LIVE_IPC,
} from '../../../../packages/skyberga/src/v1.4.ts'
import { isLiveCaption, SKYBERGA_LIVE_CAPTION_IPC } from '../../../../packages/skyberga/src/v1.5.ts'
import type { LiveCaption } from '../../../../packages/skyberga/src/v1.5.ts'
import { LIVE_KEY_PROMPT, LIVE_SCREEN_SETTINGS } from '../main/skyberga/live/live-key-wire.ts'
import type { LiveProvider, SkybergaLiveBridge } from '../../../../packages/skyberga/src/v1.4.ts'

type Ipc = {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  on(channel: string, listener: (event: unknown, data: unknown) => void): unknown
  removeListener(channel: string, listener: (event: unknown, data: unknown) => void): unknown
}
type LiveFeed = SkybergaLiveBridge & {
  onUnreadable: (listener: () => void) => () => void
  /** Caption lines main pushes beside the snapshots. A line that cannot be read is dropped. */
  onCaption: (listener: (caption: LiveCaption) => void) => () => void
  /** Opens the System Settings list that the pause of Live asks for, and nothing without one. */
  openScreenSettings: () => Promise<void>
}

export function createSkybergaLiveBridge(ipc: Ipc, mainFrame: boolean): LiveFeed | null {
  if (!mainFrame) return null
  const unreadable = new Set<() => void>()

  return {
    async getSnapshot() {
      const value = await ipc.invoke(SKYBERGA_LIVE_IPC.getSnapshot)

      if (value !== null && !isLiveSnapshot(value)) throw new TypeError('Invalid Live snapshot')

      return value
    },
    async command(command) {
      if (!isLiveCommand(command)) return { ok: false, error: 'live_policy_denied' }
      const result = await ipc.invoke(SKYBERGA_LIVE_IPC.command, command).catch(() => null)

      return isLiveCommandReply(result) &&
        (command.type === 'startLive'
          ? isLiveStartReplyFor(command, result)
          : !result.ok ||
            (result.snapshot.sessionId === command.sessionId &&
              result.snapshot.generation === command.generation))
        ? result
        : { ok: false, error: 'live_comm_error' }
    },
    async prepareVoiceConnection(scope) {
      if (!isVoiceConnectionScope(scope)) return null
      const result = await ipc
        .invoke(SKYBERGA_LIVE_IPC.prepareVoiceConnection, scope)
        .catch(() => null)

      return isVoiceConnectionOffer(result) ? result : null
    },
    onUnreadable(listener) {
      unreadable.add(listener)

      return () => {
        unreadable.delete(listener)
      }
    },
    onSnapshot(listener) {
      const receive = (_event: unknown, value: unknown) => {
        if (isLiveSnapshot(value)) listener(value)
        else for (const notify of unreadable) notify()
      }

      ipc.on(SKYBERGA_LIVE_IPC.snapshot, receive)

      return () => ipc.removeListener(SKYBERGA_LIVE_IPC.snapshot, receive)
    },
    onCaption(listener) {
      const receive = (_event: unknown, value: unknown) => {
        if (isLiveCaption(value)) listener(value)
      }

      ipc.on(SKYBERGA_LIVE_CAPTION_IPC, receive)

      return () => ipc.removeListener(SKYBERGA_LIVE_CAPTION_IPC, receive)
    },
    async openScreenSettings() {
      await ipc.invoke(LIVE_SCREEN_SETTINGS).catch(() => undefined)
    },
  }
}

/** Key setup is separate from the frozen Live bridge and never accepts a secret. */
export function createLiveKeychainBridge(ipc: Ipc) {
  return {
    async openKeyPrompt(provider: LiveProvider) {
      if (!isLiveProvider(provider)) return { saved: false }
      const result = await ipc.invoke(LIVE_KEY_PROMPT, provider).catch(() => null)

      return {
        saved:
          !!result &&
          typeof result === 'object' &&
          Object.keys(result).length === 1 &&
          (result as { saved?: unknown }).saved === true,
      }
    },
  }
}
