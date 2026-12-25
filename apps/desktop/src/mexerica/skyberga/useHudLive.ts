import { useEffect, useRef, useState } from 'react'

import { sky } from './copy.ts'
import {
  askFor,
  keptOf,
  prepareOffer,
  setupOf,
  usesVoiceConnection,
  voiceConnectionReady,
  voiceConnectionRefusal,
  voiceConnectionSetup,
} from './hud-live-ask.ts'
import { opensMacSettings } from './live-audio-copy.ts'
import { sameLiveConfig } from './live-preferences.ts'
import { echoesLivePause, LIVE_ERROR_COPY, liveErrorFor, liveView } from './live-view.ts'
import { useLiveCap } from './useLiveCap.ts'
import { useLiveCaptions } from './useLiveCaptions.ts'
import { useSkybergaLive } from './useSkybergaLive.ts'

import type { SessionSnapshot } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { Asked, ConfigAsked, LiveSetup } from './hud-live-ask.ts'
import type { HudLiveSettings } from './hud-shell-hooks.ts'
import type { LiveBargeInCause, LiveCommand, LiveConfig, SkybergaLiveFeed } from './live-bridge.ts'
import type { LiveAction, LiveView } from './live-view.ts'
import type { LiveCaptions } from './useLiveCaptions.ts'

type Scope = { sessionId: string; generation: number }
/** A command without the scope it is sent under: the panel fills that in. */
type Ask<C = LiveCommand> = C extends unknown ? Omit<C, keyof Scope> : never

/** Providers whose Live can request a click or typing; the others only talk or point. */
export const actsIn = (config: LiveConfig) =>
  config.provider === 'gemini_live' || config.provider === 'openai_realtime'

export type { LiveSetup } from './hud-live-ask.ts'

/** Everything the panel draws and reports about Live mode. Absent, there is no Live at all. */
export type HudLive = {
  view: LiveView
  /** What Live heard, answered and is doing, while it is on the air. */
  captions: LiveCaptions
  /** The Live button: lit while a stream exists, off with a reason when it cannot start. */
  entry: { on: boolean; disabled: boolean; title: string }
  /** Close to the cap: whether this session may spend a step more. Null once answered. */
  capQuestion: string | null
  /** Main is preparing the saved Voice connection; the call starts by itself once it is ready. */
  preparingVoiceConnection: boolean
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
  /** Closes what is missing, or gives up a start still being prepared. */
  onCancel: () => void
  /** No keeps the cap as it is, and Live pauses when it gets there. */
  onCap: (accepted: boolean) => void
  onMic: () => void
  onInterrupt: (cause: Extract<LiveBargeInCause, 'manual' | 'escape'>) => void
  onAction: (action: LiveAction) => void
  onEnd: () => void
  onDismiss: () => void
  onOpenSettings: () => void
}

const placeOf = (scope: Scope | null) =>
  scope ? `${scope.sessionId}/${String(scope.generation)}` : ''
const same = sameLiveConfig

type Refused = ReturnType<typeof useSkybergaLive>['refused']

function errorOf(refused: Refused, view: LiveView): HudLive['error'] {
  if (!refused) return null
  const code = liveErrorFor(refused.config, refused.error)

  if (echoesLivePause(code, view, refused.config)) return null
  const voice = voiceConnectionRefusal(refused.config, code)

  if (voice) return voice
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

  return settings.consent &&
    voiceConnectionReady(settings) &&
    running !== null &&
    same(running, settings.config)
    ? 'yes'
    : 'settings'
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

function entryTitle(on: boolean, scope: Scope | null, settings: HudLiveSettings | null): SkyKey {
  if (on) return 'End Live mode'
  if (!scope) return 'Start a session to use Live mode'

  return settings ? 'Turn Live mode on' : 'Reading the Live settings…'
}

/**
 * Live mode in the panel. The click that turns it on is the yes: it starts what the person chose
 * and allowed in Settings, with the config Settings has right then. Everything else is one command
 * each. Nothing here starts, resumes or unmutes by itself.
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
  now: () => number
}): HudLive | undefined {
  const { feed, session, settings } = options
  const live = useSkybergaLive(feed)
  const [asked, setAsked] = useState<Asked | null>(null)
  const { snapshot } = live
  const view = liveView(snapshot, live.unknown, sky)
  const off = view.phase === 'off'
  const scope = scopeOf(off, session, snapshot)
  const place = placeOf(scope)
  const kept = keptOf(asked, off, view.phase === 'paused', place, settings)
  // What is still open now, for an offer that arrives later.
  const open = useRef<Asked | null>(null)

  useEffect(() => {
    open.current = kept
  }, [kept])
  const captions = useLiveCaptions(
    feed,
    snapshot,
    view.phase === 'listening' || view.phase === 'speaking',
  )

  const send = (command: Ask) => {
    if (scope)
      void live.send({ sessionId: scope.sessionId, generation: scope.generation, ...command })
  }
  const cap = useLiveCap(view, scope?.sessionId, send)

  if (asked !== null && kept === null) setAsked(null)
  if (!feed) return undefined

  const end = () => {
    setAsked(null)
    send({ type: 'stopLive' })
  }
  const running = snapshot?.config ?? null
  const resume = resumeOf(running, settings)
  const preparingVoiceConnection = kept !== null && 'config' in kept && kept.offer === undefined
  const setup = voiceConnectionSetup(kept) ?? setupOf(kept)

  const settle = (next: Asked | null) => {
    open.current = next
    setAsked(next)
  }
  const call = (next: ConfigAsked) => {
    if (!scope) return
    settle(next)
    prepareOffer(next, scope, feed, {
      now: options.now,
      open: () => open.current === next,
      settle,
      start: send,
    })
  }
  const start = (config: LiveConfig) => {
    const actFirst =
      actsIn(config) && options.actAllowed === true && session?.mode === 'show' && options.enterAct

    if (!actFirst) return send({ type: 'startLive', config })
    void actFirst().then((next) => {
      if (next) void live.send({ ...next, type: 'startLive', config })
    })
  }

  return {
    view,
    captions,
    entry: entryOf(off, scope, settings),
    capQuestion: cap.question,
    preparingVoiceConnection,
    setup,
    error: errorOf(live.refused, view),
    busy: live.pending,
    canEnd: scope !== null,
    resume,
    onEntry: () => {
      if (!off) return end()
      if (!scope || !settings) return
      live.dismiss()
      const next = askFor(place, settings)

      if (!('config' in next)) settle(next)
      else if (usesVoiceConnection(next.config)) call(next)
      else start(next.config)
    },
    onCancel: () => settle(null),
    onCap: (accepted) => (accepted ? cap.raise() : cap.keep()),
    onMic: () => {
      if (view.micButton) send({ type: view.micButton === 'mute' ? 'muteMic' : 'unmuteMic' })
    },
    onInterrupt: (cause) => {
      // Only speech can be interrupted, and only while it is being spoken.
      if (view.canInterrupt) send({ type: 'bargeIn', cause })
    },
    onAction: (action) => {
      if (action === 'end') end()
      else if (action === 'raiseCap') cap.raise()
      else if (action === 'openSettings') options.onOpenSettings()
      else if (opensMacSettings(action)) feed?.openScreenSettings()
      else if (action === 'unmute' || action === 'continue') {
        if (view.phase === 'paused' && running?.credentialSource === 'voice_connection') {
          if (resume === 'yes')
            call({
              place,
              config: running,
              restart: action === 'unmute' ? 'unmuteMic' : 'startLive',
            })
          else if (resume === 'settings') options.onOpenSettings()
        } else if (action === 'unmute') send({ type: 'unmuteMic' })
        else if (view.phase === 'paused' && running && resume === 'yes')
          send({ type: 'startLive', config: running })
      }
    },
    onEnd: end,
    onDismiss: live.dismiss,
    onOpenSettings: options.onOpenSettings,
  }
}
