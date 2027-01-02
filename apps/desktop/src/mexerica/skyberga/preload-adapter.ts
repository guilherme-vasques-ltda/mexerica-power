// The way from the components to main, through what the preload puts on `window`. If that is
// missing or not whole, Skyberga is not available in this window, and that is what is shown:
// the stand-ins used by demos and tests are never an answer here. Everything main says is read
// again on this side before a component sees it.
import {
  isCommandReply,
  isLiveProvider,
  isPointPinCommand,
  isPointPinResult,
  isPointReplyCommand,
  isPointReplyResult,
  isSessionCommand,
  isSessionSnapshot,
} from '../../../../../packages/skyberga/src/v1.4.ts'

import { isFocusTarget } from './bridge.ts'
import { safeCropSrc } from './crop-src.ts'
import { guardLive, hasLiveBridge } from './live-bridge.ts'
import { guardSettings } from './settings-guard.ts'

import type {
  PointReplyCommand,
  PointReplyResult,
  SkybergaPointBridge,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import type {
  CommandReply,
  SessionSnapshot,
  SkybergaBridge,
  SkybergaFocusTarget,
  SkybergaSettingsBridge,
} from './bridge.ts'
import type { SkybergaLiveFeed } from './live-bridge.ts'
import type { SkybergaNotesBridge } from '../../../shared/mexerica/skyberga-notes.ts'
import type { SkybergaSavedBridge } from '../../../shared/mexerica/skyberga-saved/messages.ts'

/** What the preload exposes as `window.mexericaSkyberga`. */
export type SkybergaPreloadApi = {
  session: SkybergaBridge
  settings: SkybergaSettingsBridge
  /** A local, temporary address for the preview of a pending crop. Null when there is none. */
  getCropPreviewSrc: (cropPreviewRef: string) => Promise<string | null>
  /**
   * Main asks the panel to take the keyboard, and says where: its shortcut, or a click on the
   * card or on the composer. The place is main's to name; the panel never picks another.
   */
  onFocusRequest: (listener: (target: SkybergaFocusTarget) => void) => () => void
  /**
   * Point and Ask 1.1: pinned targets and the actions on an answer. Absent on a preload that
   * does not have it; the panel then works as it did with one target, and offers none of this.
   */
  point?: SkybergaPointBridge
  /**
   * Live mode, contract 1.4: the microphone and the screen sent live to one provider. Absent
   * on a preload that does not have it; the panel then offers no Live at all, and everything
   * else works as it did.
   */
  live?: SkybergaLiveFeed
  /** Requests kept under a name. Absent on a preload that does not have them. */
  saved?: SkybergaSavedBridge
  /** Notes for apps. Absent on a preload that does not have them. */
  notes?: SkybergaNotesBridge
}

type Loose = Record<string, unknown>

const SESSION = ['getSnapshot', 'command', 'onSnapshot'] as const
const SETTINGS = ['load', 'update', 'pickApp', 'openKeyPrompt', 'testConnection'] as const
const POINT = ['pins', 'reply'] as const
const ECHOED = ['sessionId', 'generation', 'replyId', 'action'] as const
const CROP_REF = /^crop-[a-zA-Z0-9_-]+$/

const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null
const has = (value: unknown, names: readonly string[]): value is Loose =>
  isObject(value) && names.every((name) => typeof value[name] === 'function')
const comm = (): CommandReply => ({ ok: false, error: 'comm_error' })

/** A snapshot main sent, or null. */
export function readSnapshot(value: unknown): SessionSnapshot | null {
  return isSessionSnapshot(value) ? value : null
}

function guardSession(session: SkybergaBridge): SkybergaBridge {
  return {
    getSnapshot: async () => {
      try {
        return readSnapshot(await session.getSnapshot())
      } catch {
        return null
      }
    },
    command: async (command) => {
      if (!isSessionCommand(command)) return { ok: false, error: 'invalid_command' }
      try {
        const reply: unknown = await session.command(command)

        if (isObject(reply) && reply.ok === true) {
          const snapshot = readSnapshot(reply.snapshot)

          return snapshot ? { ok: true, snapshot } : comm()
        }

        return isCommandReply(reply) ? reply : comm()
      } catch {
        return comm()
      }
    },
    onSnapshot: (listener) => {
      const off: unknown = session.onSnapshot((next: unknown) => {
        const snapshot = readSnapshot(next)

        if (snapshot) listener(snapshot)
      })

      return () => {
        if (typeof off === 'function') (off as () => void)()
      }
    },
  }
}

/** Main's answer about an action on a reply counts only if it is about that very request. */
const answers = (result: PointReplyResult, command: PointReplyCommand) =>
  ECHOED.every((field) => result[field] === command[field])

function guardPoint(point: SkybergaPointBridge): SkybergaPointBridge {
  return {
    // The same closed commands main checks: one of four, with no more than its own fields. The
    // limit of pins is main's to keep, and it answers `pin_limit` when it is reached.
    pins: async (command) => {
      if (!isPointPinCommand(command)) return { ok: false, error: 'invalid_command' }
      try {
        const result: unknown = await point.pins(command)

        return isPointPinResult(result) ? result : comm()
      } catch {
        return comm()
      }
    },
    // The request names the answer and the action, never the text or the place: main has both.
    reply: async (command) => {
      const failed: PointReplyResult = { ...command, ok: false, reason: 'comm_error' }

      if (!isPointReplyCommand(command)) return failed
      try {
        const result: unknown = await point.reply(command)

        return isPointReplyResult(result) && answers(result, command) ? result : failed
      } catch {
        return failed
      }
    },
  }
}

/**
 * The preload API, checked and wrapped, or null when this window does not have all of it.
 * Null is final: the caller says Skyberga is unavailable. It never stands in demo data.
 */
export function resolveSkybergaPreloadApi(
  source: unknown = (globalThis as { window?: unknown }).window,
): SkybergaPreloadApi | null {
  const api: unknown = isObject(source) ? source.mexericaSkyberga : null

  if (
    !isObject(api) ||
    !has(api.session, SESSION) ||
    !has(api.settings, SETTINGS) ||
    typeof api.getCropPreviewSrc !== 'function' ||
    typeof api.onFocusRequest !== 'function'
  )
    return null
  const raw = api as SkybergaPreloadApi
  const { point, live, liveKeychain, saved, notes } = api
  const settings = guardSettings(raw.settings)

  if (has(liveKeychain, ['openKeyPrompt'])) {
    const keys = liveKeychain as { openKeyPrompt: (provider: unknown) => Promise<unknown> }

    settings.openLiveKeyPrompt = async (provider) => {
      if (!isLiveProvider(provider)) throw new TypeError('Invalid Live provider')
      const result = await keys.openKeyPrompt(provider)
      const saved =
        isObject(result) && Reflect.ownKeys(result).length === 1 && result.saved === true

      return { saved, settings: await settings.load() }
    }
  }

  return {
    // Whole or not at all, as with 1.1: half a Live bridge is a preload without Live.
    ...(hasLiveBridge(live) ? { live: guardLive(live) } : {}),
    // Whole or not at all: half of it is treated as a preload that does not have 1.1.
    ...(has(point, POINT) ? { point: guardPoint(point as unknown as SkybergaPointBridge) } : {}),
    // Its preload already checks both ways.
    ...(has(saved, ['command', 'onState']) ? { saved: saved as SkybergaSavedBridge } : {}),
    ...(typeof notes === 'function' ? { notes: notes as SkybergaNotesBridge } : {}),
    session: guardSession(raw.session),
    settings,
    getCropPreviewSrc: async (cropPreviewRef) => {
      if (typeof cropPreviewRef !== 'string' || !CROP_REF.test(cropPreviewRef)) return null
      try {
        return safeCropSrc(await raw.getCropPreviewSrc(cropPreviewRef))
      } catch {
        return null
      }
    },
    onFocusRequest: (listener) => {
      // Only the place main named is passed on. A request that names no known place is dropped:
      // the panel never guesses where the keyboard was meant to go.
      const forward = (target?: unknown) => {
        if (isFocusTarget(target)) listener(target)
      }
      const off: unknown = raw.onFocusRequest(forward)

      return () => {
        if (typeof off === 'function') (off as () => void)()
      }
    },
  }
}
