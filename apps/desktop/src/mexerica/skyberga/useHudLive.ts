import { useState } from 'react'

import { LIVE_PAUSE_ERRORS } from '../../../../../packages/skyberga/src/v1.4.ts'

import { sameLiveConfig } from './live-preferences.ts'
import { sky } from './copy.ts'
import { LIVE_ERROR_COPY, liveErrorFor, liveQuestion, liveView } from './live-view.ts'
import { useLiveCaptions } from './useLiveCaptions.ts'
import { useSkybergaLive } from './useSkybergaLive.ts'

import type { SessionSnapshot } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { HudLiveSettings } from './hud-shell-hooks.ts'
import type {
  LiveBargeInCause,
  LiveCommand,
  LiveConfig,
  LiveError,
  SkybergaLiveFeed,
} from './live-bridge.ts'
import type { LiveAction, LiveView } from './live-view.ts'
import type { LiveCaptions } from './useLiveCaptions.ts'

type Scope = { sessionId: string; generation: number }
/** A command without the scope it is sent under: the panel fills that in. */
type Ask<C = LiveCommand> = C extends unknown ? Omit<C, keyof Scope> : never

/** Providers whose Live can request a click or typing; the others only talk or point. */
export const actsIn = (config: LiveConfig) =>
  config.provider === 'gemini_live' || config.provider === 'openai_realtime'

/** Why Live cannot be turned on yet, said with a way to Settings. */
export type LiveSetup = 'config' | 'consent'

/** Everything the panel draws and reports about Live mode. Absent, there is no Live at all. */
export type HudLive = {
  view: LiveView
  /** What Live heard, answered and is doing, while it is on the air. */
  captions: LiveCaptions
  /** The Live button: lit while a stream exists, off with a reason when it cannot start. */
  entry: { on: boolean; disabled: boolean; title: string }
  /** The question open before Live turns on: what goes live, and to whom. */
  question: string | null
  setup: LiveSetup | null
  /** The last command main refused, in its own words. */
  error: { code: string; title: string; lines: string[]; settings: boolean } | null
  /** A command is on its way: the buttons wait for main's answer. */
  busy: boolean
  /** False when there is no session to send a stop to. */
  canEnd: boolean
  /**
   * Whether a paused stream may go on: `yes` only while Settings still allows that very
   * config, `wait` while Settings is being read, `settings` when the choice or its permission
   * changed and has to be looked at there first.
   */
  resume: 'yes' | 'wait' | 'settings'
  onEntry: () => void
  onAnswer: (accepted: boolean) => void
  onMic: () => void
  onInterrupt: (cause: Extract<LiveBargeInCause, 'manual' | 'escape'>) => void
  onAction: (action: LiveAction) => void
  onEnd: () => void
  onDismiss: () => void
  onOpenSettings: () => void
}

type Asked = { place: string; config: LiveConfig } | { place: string; setup: LiveSetup }

const placeOf = (scope: Scope | null) =>
  scope ? `${scope.sessionId}/${String(scope.generation)}` : ''
const same = sameLiveConfig

type Refused = ReturnType<typeof useSkybergaLive>['refused']

/** What was asked stands only where it was asked, with Settings still saying the same. */
function stands(asked: Asked, place: string, settings: HudLiveSettings | null): boolean {
  if (asked.place !== place || settings === null) return false
  if ('config' in asked) return settings.consent && same(asked.config, settings.config)

  return asked.setup === 'config' ? !settings.config : !settings.consent
}

const PAUSE_ECHOES = new Set<string>(Object.values(LIVE_PAUSE_ERRORS))

/**
 * A start a pause stopped answers with that pause's error. While the pause notice shows, or once
 * the stream runs again, that error says nothing new, so only the pause notice speaks.
 */
function echoesPause(code: LiveError, view: LiveView, config: LiveConfig | null): boolean {
  if (view.pause)
    return (
      code === (LIVE_PAUSE_ERRORS[view.pause.reason] ?? 'live_policy_denied') ||
      (view.pause.reason === 'provider_disconnected' && code === `${config?.provider}_disconnected`)
    )

  return PAUSE_ECHOES.has(code) && (view.phase === 'listening' || view.phase === 'speaking')
}

function errorOf(refused: Refused, view: LiveView): HudLive['error'] {
  if (!refused) return null
  const code = liveErrorFor(refused.config, refused.error)

  if (echoesPause(code, view, refused.config)) return null
  const copy = LIVE_ERROR_COPY[code]

  return {
    code,
    title: sky(copy.title),
    lines: copy.lines.map((line) => sky(line)),
    settings: copy.settings,
  }
}

/** Whether Settings, as read now, still allows the config of the paused stream. */
function resumeOf(running: LiveConfig | null, settings: HudLiveSettings | null): HudLive['resume'] {
  if (!settings) return 'wait'

  return settings.consent && running !== null && same(running, settings.config) ? 'yes' : 'settings'
}

function entryOf(off: boolean, scope: Scope | null, settings: HudLiveSettings | null) {
  return {
    on: !off,
    // Ending needs only a session. Starting also needs to know what Settings says.
    disabled: !scope || (off && !settings),
    title: sky(entryTitle(!off, scope, settings)),
  }
}

/**
 * A stream that exists is spoken to under its own scope. With Live off, a start belongs to
 * the session the panel shows now, not to wherever an old stream ended.
 */
function scopeOf(off: boolean, session: Scope | null, stream: Scope | null): Scope | null {
  return off ? (session ?? stream) : (stream ?? session)
}

/** What was asked, while it still stands: only with Live off, and where it was asked. */
function keptOf(
  asked: Asked | null,
  off: boolean,
  place: string,
  settings: HudLiveSettings | null,
) {
  return asked !== null && off && stands(asked, place, settings) ? asked : null
}

const configOf = (kept: Asked | null) => (kept && 'config' in kept ? kept.config : null)
const setupOf = (kept: Asked | null) => (kept && 'setup' in kept ? kept.setup : null)

/** The question to open when the Live button is pressed with Live off. */
function askFor(place: string, settings: HudLiveSettings): Asked {
  if (!settings.config) return { place, setup: 'config' }

  return settings.consent ? { place, config: settings.config } : { place, setup: 'consent' }
}

function entryTitle(on: boolean, scope: Scope | null, settings: HudLiveSettings | null): SkyKey {
  if (on) return 'End Live mode'
  if (!scope) return 'Start a session to use Live mode'

  return settings ? 'Turn Live mode on' : 'Reading the Live settings…'
}

/**
 * Live mode in the panel. Turning it on is never one click: the panel first says what goes
 * live and to whom, and only that answer sends `startLive`, with the config and the permission
 * Settings has right then. Everything else is one command each. Nothing here starts, resumes
 * or unmutes by itself.
 */
export function useHudLive(options: {
  feed: SkybergaLiveFeed | undefined
  /** The session of the panel: a first start is sent under it. */
  session: SessionSnapshot | null
  /** What Settings says of Live, from the read in course. Null while it is not known. */
  settings: HudLiveSettings | null
  /** Settings allow the modes that act, from the read in course. */
  actAllowed?: boolean
  /**
   * Moves the panel's session to Act and answers the scope it moved to, or null when main
   * refused. Turning Live on with acting allowed is the person's choice of Act for this session.
   */
  enterAct?: () => Promise<Scope | null>
  onOpenSettings: () => void
}): HudLive | undefined {
  const { feed, session, settings } = options
  const live = useSkybergaLive(feed)
  const [asked, setAsked] = useState<Asked | null>(null)
  const { snapshot } = live
  const view = liveView(snapshot, live.unknown, sky)
  const off = view.phase === 'off'
  const scope = scopeOf(off, session, snapshot)
  const place = placeOf(scope)
  const kept = keptOf(asked, off, place, settings)
  const captions = useLiveCaptions(
    feed,
    snapshot,
    view.phase === 'listening' || view.phase === 'speaking',
  )

  if (asked !== null && kept === null) setAsked(null)
  if (!feed) return undefined

  const send = (command: Ask) => {
    if (scope)
      void live.send({ sessionId: scope.sessionId, generation: scope.generation, ...command })
  }
  const end = () => send({ type: 'stopLive' })
  const running = snapshot?.config ?? null
  const resume = resumeOf(running, settings)
  const config = configOf(kept)
  const actFirst =
    config !== null &&
    actsIn(config) &&
    options.actAllowed === true &&
    session?.mode === 'show' &&
    options.enterAct !== undefined

  return {
    view,
    captions,
    entry: entryOf(off, scope, settings),
    question:
      config &&
      [
        liveQuestion(config, sky),
        (actFirst || (actsIn(config) && session?.mode === 'act')) &&
          sky(
            'Live acts here on its own: it clicks, types and switches apps for you. It stops and asks you only at password fields, the Vault and payments.',
          ),
        config.videoEnabled &&
          sky(
            'If you switch to another window or app, Live sees the new one and sends it to the provider, without asking again.',
          ),
      ]
        .filter(Boolean)
        .join(' '),
    setup: setupOf(kept),
    error: errorOf(live.refused, view),
    busy: live.pending,
    canEnd: scope !== null,
    resume,
    onEntry: () => {
      if (!off) return end()
      if (!scope || !settings) return
      live.dismiss()
      setAsked(askFor(place, settings))
    },
    onAnswer: (accepted) => {
      setAsked(null)
      // Checked again at the click: the yes counts only where the question still stands.
      if (!accepted || !config) return
      if (actFirst)
        void options.enterAct!().then((next) => {
          if (next) void live.send({ ...next, type: 'startLive', config })
        })
      else send({ type: 'startLive', config })
    },
    onMic: () => {
      if (view.micButton) send({ type: view.micButton === 'mute' ? 'muteMic' : 'unmuteMic' })
    },
    onInterrupt: (cause) => {
      // Only speech can be interrupted, and only while it is being spoken.
      if (view.canInterrupt) send({ type: 'bargeIn', cause })
    },
    onAction: (action) => {
      if (action === 'end') end()
      else if (action === 'openSettings') options.onOpenSettings()
      else if (action === 'openScreenSettings') feed?.openScreenSettings()
      else if (action === 'unmute') send({ type: 'unmuteMic' })
      // A paused stream goes on only by this click, as a new start of what was running, and
      // only while Settings still allows exactly that.
      else if (view.phase === 'paused' && running && resume === 'yes')
        send({ type: 'startLive', config: running })
    },
    onEnd: end,
    onDismiss: live.dismiss,
    onOpenSettings: options.onOpenSettings,
  }
}
