// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createLiveKeychainBridge, createSkybergaLiveBridge } from './skyberga-live.ts'
import { STEP_RESULT_IPC, isStepResult } from '../../shared/mexerica/skyberga-result.ts'
import type { StepResult } from '../../shared/mexerica/skyberga-result.ts'
import { isEngineStatus } from '../../../../packages/skyberga/src/engine-status.ts'
import {
  SKYBERGA_IPC,
  SKYBERGA_POINT_IPC,
  isCommandReply,
  isPointPinCommand,
  isPointPinResult,
  isPointReplyCommand,
  isPointReplyResult,
  isJevSource,
  isKeyPromptArgs,
  isSessionCommand,
  isSessionSnapshot,
} from '../../../../packages/skyberga/src/v1.3.ts'
import type { JevKeySource } from '../../../../packages/skyberga/src/v1.3.ts'
import {
  AVAILABILITY_IPC,
  BAR_IPC,
  CHAT_IPC,
  HOST_IPC,
  INK_STATE_IPC,
  REPLY_IPC,
  isAvailability,
  isBarUpdate,
  isHostEvent,
  isInkUpdate,
  isOpenedChat,
  isPanelReply,
  isPanelRequest,
  isPanelVoiceUpdate,
  isQuickRunError,
  isVoiceUpdate,
} from '../main/mexerica/skyberga/host-wire.ts'
import {
  SETTINGS_IPC,
  isConnectionTest,
  isCropRef,
  isCropUrl,
  isFocusTarget,
  isKeyPromptResult,
  isProtectedApp,
  isSettingsPatch,
  isSettingsState,
} from '../main/mexerica/skyberga/settings-wire.ts'
import type { SkybergaSettingsBridge } from '../main/mexerica/skyberga/settings-wire.ts'

import type { BarUpdate } from '../../../../packages/skyberga/src/bar.ts'
import type { SkybergaBridge, SkybergaPointBridge } from '../../../../packages/skyberga/src/v1.3.ts'
import type {
  Availability,
  HostEvent,
  InkUpdate,
  OpenedChat,
  PanelReply,
  PanelRequest,
  PanelVoiceUpdate,
  VoiceUpdate,
} from '../main/mexerica/skyberga/host-wire.ts'
import type { FocusTarget } from '../main/mexerica/skyberga/settings-wire.ts'

type Listener = (event: unknown, value: unknown) => void
type RendererIpc = {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
  on: (channel: string, listener: Listener) => unknown
  removeListener: (channel: string, listener: Listener) => unknown
}

export function createSkybergaBridge(
  ipc: RendererIpc,
  isMainFrame: boolean,
): SkybergaBridge | null {
  if (!isMainFrame) return null

  return {
    async getSnapshot() {
      try {
        const result = await ipc.invoke(SKYBERGA_IPC.getSnapshot)

        return isSessionSnapshot(result) ? result : null
      } catch {
        return null
      }
    },
    async command(command) {
      if (!isSessionCommand(command)) return { ok: false, error: 'invalid_command' }
      try {
        const result = await ipc.invoke(SKYBERGA_IPC.command, command)

        return isCommandReply(result) ? result : { ok: false, error: 'comm_error' }
      } catch {
        return { ok: false, error: 'comm_error' }
      }
    },
    onSnapshot(listener) {
      const forward = (_event: unknown, data: unknown) => {
        if (isSessionSnapshot(data)) listener(data)
      }

      ipc.on(SKYBERGA_IPC.snapshot, forward)

      return () => {
        ipc.removeListener(SKYBERGA_IPC.snapshot, forward)
      }
    },
  }
}

export function createSkybergaPreloadApi(ipc: RendererIpc, isMainFrame: boolean) {
  const session = createSkybergaBridge(ipc, isMainFrame)

  if (!session) return null

  async function settingsResult(channel: string, ...args: unknown[]) {
    const value = await ipc.invoke(channel, ...args)

    if (!isSettingsState(value)) throw new Error('Skyberga settings unavailable')

    return value
  }

  const point: SkybergaPointBridge = {
    async pins(command) {
      if (!isPointPinCommand(command)) return { ok: false, error: 'invalid_command' }
      try {
        const result = await ipc.invoke(SKYBERGA_POINT_IPC.pins, command)

        if (
          isPointPinResult(result) &&
          (!result.ok ||
            (result.snapshot.sessionId === command.sessionId &&
              result.snapshot.generation === command.generation))
        )
          return result
      } catch {
        // The channel is fail-closed when the main process or active document changes.
      }

      return { ok: false, error: 'comm_error' }
    },
    async reply(command) {
      if (!isPointReplyCommand(command)) throw new TypeError('Invalid Skyberga point reply command')
      const { sessionId, generation, replyId, action } = command

      try {
        const result = await ipc.invoke(SKYBERGA_POINT_IPC.reply, command)

        if (
          isPointReplyResult(result) &&
          result.sessionId === sessionId &&
          result.generation === generation &&
          result.replyId === replyId &&
          result.action === action
        )
          return result
      } catch {
        // Return a closed result for this exact command.
      }

      return { sessionId, generation, replyId, action, ok: false, reason: 'comm_error' }
    },
  }

  const settings: SkybergaSettingsBridge = {
    onLiveChange(listener) {
      const notify = () => listener()

      ipc.on(SETTINGS_IPC.liveChange, notify)

      return () => {
        ipc.removeListener(SETTINGS_IPC.liveChange, notify)
      }
    },
    load: () => settingsResult(SETTINGS_IPC.load),
    async engine() {
      const value: unknown = await ipc.invoke(SETTINGS_IPC.engine)

      return isEngineStatus(value) ? value : null
    },
    async update(patch) {
      if (!isSettingsPatch(patch)) throw new Error('Invalid Skyberga settings')

      return settingsResult(SETTINGS_IPC.update, patch)
    },
    async pickApp() {
      const value = await ipc.invoke(SETTINGS_IPC.pickApp)

      return isProtectedApp(value) ? value : null
    },
    async openKeyPrompt(...args: [source?: JevKeySource]) {
      const request = args.length === 1 && args[0] === undefined ? [] : args

      if (!isKeyPromptArgs(request)) throw new TypeError('Invalid Skyberga key source')
      const value = await ipc.invoke(SETTINGS_IPC.openKeyPrompt, ...request)

      if (!isKeyPromptResult(value)) throw new Error('Skyberga key prompt unavailable')

      return value
    },
    async testConnection(source) {
      if (!isJevSource(source)) return { ok: false, reason: 'offline' }
      try {
        const value = await ipc.invoke(SETTINGS_IPC.testConnection, source)

        if (isConnectionTest(value, source)) return value
      } catch {
        // A transport failure is specific to the source requested by the caller.
      }

      return { ok: false, reason: 'offline' }
    },
  }

  function listen<T>(check: (v: unknown) => v is T, listener: (v: T) => void, channel = HOST_IPC) {
    const forward = (_: unknown, v: unknown) => {
      if (check(v)) listener(v)
    }

    ipc.on(channel, forward)

    return () => {
      ipc.removeListener(channel, forward)
    }
  }

  return {
    host: {
      async context() {
        const id = await ipc.invoke(HOST_IPC, { type: 'context' }).catch(() => null)

        return typeof id === 'string' && id.length > 0 ? id : null
      },
      async availability(): Promise<Availability> {
        try {
          const value = await ipc.invoke(AVAILABILITY_IPC)

          return isAvailability(value) ? value : 'failed'
        } catch {
          return 'bridge'
        }
      },
      /** Skyberga's own conversation in this team, or why it cannot open. */
      async chat(teamId: string): Promise<OpenedChat> {
        try {
          const value: unknown = await ipc.invoke(CHAT_IPC, teamId)

          return isOpenedChat(value) ? value : { refused: 'failed' }
        } catch {
          return { refused: 'bridge' }
        }
      },
      onReply: (listener: (reply: PanelReply | null) => void) =>
        listen((v): v is PanelReply | null => v === null || isPanelReply(v), listener, REPLY_IPC),
      request(value: PanelRequest) {
        if (isPanelRequest(value)) void ipc.invoke(HOST_IPC, value).catch(() => {})
      },
      async sendText(text: string) {
        const value = { type: 'send', text }

        if (!isPanelRequest(value)) return null
        const result = await ipc.invoke(HOST_IPC, value).catch(() => null)

        return isQuickRunError(result) ? result : null
      },
      onRequest: (listener: (event: HostEvent) => void) => listen(isHostEvent, listener),
      onStepResult: (listener: (result: StepResult | null) => void) =>
        listen(isStepResult, listener, STEP_RESULT_IPC),
      voice(sessionId: string, value: VoiceUpdate) {
        if (typeof sessionId === 'string' && isVoiceUpdate(value))
          void ipc.invoke(HOST_IPC, value, sessionId).catch(() => {})
      },
      onVoice: (listener: (value: PanelVoiceUpdate) => void) =>
        listen(isPanelVoiceUpdate, listener),
      async bar(): Promise<BarUpdate | null> {
        const value = await ipc.invoke(HOST_IPC, { type: 'barState' }).catch(() => null)

        return isBarUpdate(value) ? value : null
      },
      onBar: (listener: (value: BarUpdate) => void) => listen(isBarUpdate, listener, BAR_IPC),
      onInk: (listener: (value: InkUpdate) => void) => listen(isInkUpdate, listener, INK_STATE_IPC),
    },
    session,
    settings,
    live: createSkybergaLiveBridge(ipc, isMainFrame)!,
    liveKeychain: createLiveKeychainBridge(ipc),
    point,
    async resizeContent(size: { width: number; height: number }) {
      if (!size || ![size.width, size.height].every((n) => Number.isFinite(n) && n > 0)) return
      await ipc.invoke(SETTINGS_IPC.resize, { width: size.width, height: size.height })
    },
    async getCropPreviewSrc(ref: string) {
      if (!isCropRef(ref)) return null
      try {
        const value = await ipc.invoke(SETTINGS_IPC.crop, ref)

        return isCropUrl(value) ? value : null
      } catch {
        return null
      }
    },
    onFocusRequest(listener: (target: FocusTarget) => void) {
      const forward = (_event: unknown, target: unknown) => {
        if (isFocusTarget(target)) listener(target)
      }

      ipc.on(SETTINGS_IPC.focus, forward)

      return () => {
        ipc.removeListener(SETTINGS_IPC.focus, forward)
      }
    },
  }
}
