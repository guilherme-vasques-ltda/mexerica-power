// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the bar at the top of the screen says, in a few words. Pure, like `hud-view.ts`.

import { jobEnd, jobLeft } from './bar-job.ts'
import { partOf, sending } from './bar-part.ts'
import { voicePart } from './bar-voice.ts'
import { canResumeSession } from './bridge.ts'
import { sky, skyLanguage } from './copy.ts'
import { numbersPart } from './numbers-view.ts'
import { DEFAULT_WAKE_WORD } from './quick-preferences.ts'
import { captionTail } from './useLiveCaptions.ts'

import type { BarEnding, BarUpdate, BarGoal } from '../../../../../packages/skyberga/src/bar.ts'
import type { MexeriquinhaState } from '../mexeriquinhaState.ts'
import type { BarResult } from './bar-job.ts'
import type { CommandError, SessionSnapshot } from './bridge.ts'
import type { SkyKey, SkyLanguage } from './copy.ts'
import type { HudTone } from './hud-view.ts'
import type { HudLive } from './useHudLive.ts'

/** What the ring around the face shows. The word beside it says the same. */
export type BarPhase =
  | 'ready'
  | 'listening'
  | 'understanding'
  | 'working'
  | 'speaking'
  | 'asking'
  | 'paused'
  | 'blocked'
  | 'mic-off'
  | 'sleeping'
  | 'failed'
  | 'ended'

export type BarView = {
  phase: BarPhase
  mascot: MexeriquinhaState
  tone: HudTone
  running: boolean
  title: string
  /** The title of the bar when it is small: the state alone. */
  short: string
  detail: string | null
  /** What Continue also puts back on the air. */
  back: string | null
  /** What may still be going on during a pause, and where to look. */
  warning: string | null
  /** What a paused request still has to send, save or delete. */
  left: string | null
  /** How the last request in several steps ended, until the next action. */
  results: BarResult[]
  /** It ended with something to check or to do, and stays in view until the person closes it. */
  toClose: boolean
  /** The last thing said, while Live is on the air. */
  said: { who: 'user' | 'model'; text: string } | null
  /** What Live is sending right now. */
  onAir: { mic: boolean; screen: boolean }
  /** The microphone of this Mac is open, and what it hears stays here. */
  hears: boolean
  action: 'pause' | 'resume' | null
  canResume: boolean
  byHand?: true
  end: 'stop' | 'close'
  /** The person has something to answer, or something failed: the bar opens by itself. */
  attention: boolean
  ending: BarEnding | null
  /** A saved request being done again: how many of its steps are done. */
  steps?: { at: number; total: number }
}

export const NO_ACTIVITY: BarUpdate = {
  step: null,
  needs: null,
  hold: false,
  missed: false,
  job: null,
  ending: null,
  halt: 'stopped',
  live: null,
  hearsStop: false,
}

export type BarInput = {
  kept?: BarGoal[]
  snapshot: SessionSnapshot | null
  refused?: CommandError | null
  live?: HudLive
  /** The person is talking to the microphone of the panel. */
  recording?: boolean
  /** What was asked about a crop is on its way. */
  sending?: boolean
  /** Asked, and nothing said or done yet. */
  thinking?: boolean
  update?: BarUpdate
  /** The word the person calls it by. */
  name?: string
  language?: SkyLanguage
}

/** Live has a question or a problem of its own, not the pause it shares with the session. */
export const liveNeedsPerson = (live: HudLive | undefined, snapshot: SessionSnapshot | null) =>
  live !== undefined &&
  (live.preparingVoiceConnection ||
    Boolean(live.capQuestion) ||
    live.setup !== null ||
    live.error !== null ||
    live.view.phase === 'unknown' ||
    (live.view.phase === 'paused' &&
      snapshot?.state !== 'paused_human' &&
      live.view.pause?.reason !== 'user_interrupted'))

export function barView(input: BarInput): BarView {
  const { snapshot, live, refused, update = NO_ACTIVITY, language = skyLanguage() } = input
  const say = (key: SkyKey, vars?: Record<string, string>) => sky(key, vars, language)
  const part = voicePart(
    partOf({ ...input, update }, say),
    update.voice,
    input.name ?? DEFAULT_WAKE_WORD,
    say,
  )
  const missed = update.missed
    ? say('I asked and nobody answered, so that step was not done. Ask me again when you are here.')
    : null
  const expired = snapshot?.state === 'error' && snapshot.error === 'approval_expired'
  const ending = snapshot?.state === 'idle' || snapshot?.state === 'error' ? update.ending : null
  const job = jobEnd(update, language, snapshot?.state, input.kept, Boolean(ending))
  const { yours, results, toClose } = job
  const needs =
    !ending && snapshot && snapshot.state !== 'stopped' ? (update.needs ?? missed ?? yours) : null
  const phase = live?.view.phase
  const who = phase === 'speaking' ? 'model' : 'user'
  const said = phase === 'speaking' || phase === 'listening' ? live?.captions[who] : null
  const onAir = { mic: sending(live, 'mic'), screen: sending(live, 'screen') }
  // It goes on until told to stop, so the bar says how. What is said to Live does not pause it:
  // “say stop” is offered only while the microphone of this Mac would act on it.
  const goesOn = part.running === true && update.hold
  const spoken = goesOn && update.hearsStop
  const short = ending || needs ? say('I need you') : (part.short ?? part.title)

  return {
    running: false,
    detail: null,
    back: null,
    warning: null,
    action: 'pause',
    end: 'stop',
    ...part,
    ending,
    ...(ending
      ? ({
          mascot: 'precisa-resposta',
          phase: 'asking',
          tone: 'attention',
          running: false,
          detail: null,
        } as const)
      : {}),
    ...(job.replacesDetail && { detail: null, ...(toClose && { tone: 'warning' }) }),
    ...(goesOn && {
      detail: spoken
        ? say('{action}… say “stop”', { action: part.detail ?? part.title })
        : say('Esc twice pauses. Stop ends it.'),
    }),
    ...(needs
      ? {
          mascot: 'precisa-resposta',
          phase: 'asking',
          tone: 'attention',
          // Right after it ran out, the notice below says it, with the button that closes both.
          detail: needs === missed && expired ? null : needs,
        }
      : {}),
    title: needs || ending ? short : part.title,
    short,
    onAir,
    hears: update.voice?.mic === 'open' && !onAir.mic,
    left: snapshot?.state === 'paused_human' ? jobLeft(update.job, language) : null,
    results,
    toClose,
    said: said ? { who, text: captionTail(said) } : null,
    canResume: canResumeSession(snapshot),
    attention:
      Boolean(ending) ||
      needs !== null ||
      toClose ||
      snapshot?.state === 'pointing' ||
      Boolean(update.point?.problem) ||
      Boolean(refused) ||
      snapshot?.state === 'awaiting_approval' ||
      snapshot?.state === 'confirming_crop' ||
      snapshot?.state === 'error' ||
      (snapshot?.state === 'paused_human' &&
        (snapshot.pauseReason === 'secureInput' ||
          snapshot.pauseReason === 'approvalExpired' ||
          update.halt === 'unconfirmed')) ||
      liveNeedsPerson(live, snapshot),
    // What waits for the person comes before the numbers.
    ...numbersPart(update.numbers, say, Boolean(ending || needs)),
  }
}

/** Nothing to stop: it waits to be asked. */
export const atRest = ({ phase }: Pick<BarView, 'phase'>) =>
  phase === 'ready' || phase === 'sleeping' || phase === 'mic-off'

/** What the person has to do is never cut short, and beside Continue there is no room for it. */
export const inCard = (view: BarView) =>
  !atRest(view) && (view.attention || view.action === 'resume')

/** The bar already says the state, so its body keeps only failures, and hints only while open. */
export function barBodyView<V extends { notice: { kind: string } | null }>(view: V, open: boolean) {
  return {
    ...view,
    notice: view.notice?.kind === 'error' ? view.notice : null,
    ...(open ? {} : { hint: null, summary: null, evidence: null }),
  }
}
