// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 304] -- One place says what the bar shows. */
// What the bar at the top of the screen says, in a few words. Pure, like `hud-view.ts`.
import { workInCourse } from '../../../../../packages/skyberga/src/bar.ts'
import { jobEnd, jobLeft } from './bar-job.ts'
import { DOING, THING } from './bar-words.ts'
import { canResumeSession } from './bridge.ts'
import { COMES_BACK } from './live-view.ts'
import { numbersPart } from './numbers-view.ts'
import { captionTail } from './useLiveCaptions.ts'
import { sky, skyLanguage } from './copy.ts'

import type { BarEnding, BarUpdate } from '../../../../../packages/skyberga/src/bar.ts'
import type { MexeriquinhaState } from '../mexeriquinhaState.ts'
import type { PartStatus } from '../delegation-card/delegation.ts'
import type { BarResult } from './bar-job.ts'
import type { BarGoal } from '../../../../../packages/skyberga/src/bar.ts'
import type { CommandError, SessionSnapshot } from './bridge.ts'
import type { SkyKey, SkyLanguage } from './copy.ts'
import type { HudTone } from './hud-view.ts'
import type { HudLive } from './useHudLive.ts'

export type BarView = {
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
  action: 'pause' | 'resume' | null
  canResume: boolean
  byHand?: true
  end: 'stop' | 'close'
  /** The person has something to answer, or something failed: the bar opens by itself. */
  attention: boolean
  ending: BarEnding | null
  /** A saved request being done again, one part for each step. In place of the dot. */
  wheel?: PartStatus[]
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
  notch: null,
  home: true,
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
  update?: BarUpdate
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

const sending = (live: HudLive | undefined, medium: 'mic' | 'screen') =>
  live?.view.media.some(({ kind, state }) => kind === medium && state === 'live') ?? false

type Part = Pick<BarView, 'mascot' | 'tone' | 'title'> & Partial<BarView>

function pausedPart(
  snapshot: Extract<SessionSnapshot, { state: 'paused_human' }>,
  { live, update = NO_ACTIVITY }: BarInput,
  say: (key: SkyKey) => string,
): Part {
  const { halt } = update
  const unsure = halt === 'unconfirmed'
  const stopped = unsure || halt === 'stopped'
  const { pauseReason } = snapshot
  const back = live?.view.pause?.comesBack
  const secure = pauseReason === 'secureInput'
  const lost = pauseReason === 'tapLost' || pauseReason === 'disconnected'
  const unanswered = pauseReason === 'approvalExpired'

  return {
    mascot: secure || unsure ? 'precisa-resposta' : stopped ? 'dormindo' : 'livre',
    tone: secure || unsure ? 'attention' : 'warning',
    title: say(secure || unsure ? 'I need you' : stopped ? 'Paused' : 'Pausing…'),
    // What comes back already says that Continue goes on, so it takes the place of that line.
    detail:
      !secure && !lost && !unanswered && (back || unsure || !stopped)
        ? null
        : say(
            secure
              ? back && !workInCourse(update)
                ? 'Leave the password field to resume.'
                : 'Leave the password field, then choose Continue.'
              : lost
                ? halt === 'stopped'
                  ? 'I stopped to be safe. Continue comes back when I can go on.'
                  : 'Continue comes back when I can go on.'
                : unanswered
                  ? 'The time to answer ran out. That step was not done. Choose Continue, then ask me again.'
                  : 'I stopped. Choose Continue when you want me back.',
          ),
    back: back ? say(COMES_BACK[back]) : null,
    warning: unsure ? say('I could not confirm that I stopped in Chrome. Check it there.') : null,
    action: 'resume',
  }
}

function idlePart(
  { live, recording }: BarInput,
  step: string | null,
  say: (key: SkyKey) => string,
): Part {
  const phase = live?.view.phase

  // Between two steps of the same work it is still working.
  if (step) return { mascot: 'trabalhando', tone: 'brand', running: true, title: step }
  if (phase === 'connecting')
    return { mascot: 'livre', tone: 'neutral', title: say('Getting ready') }
  if (phase === 'speaking')
    return { mascot: 'livre', tone: 'brand', running: true, title: say('Speaking') }
  if (recording || (phase === 'listening' && sending(live, 'mic')))
    return { mascot: 'livre', tone: 'brand', running: true, title: say('Listening') }

  return {
    mascot: 'livre',
    tone: 'neutral',
    title: say('Ready'),
    detail: say('Tell me what to do.'),
  }
}

function partOf(input: BarInput, say: (key: SkyKey) => string): Part {
  const { snapshot, refused, update = NO_ACTIVITY } = input
  const asking = {
    mascot: 'precisa-resposta',
    tone: 'attention',
    title: say('I need you'),
  } as const
  const working = { mascot: 'trabalhando', tone: 'brand', running: true } as const
  const failed = { mascot: 'erro', tone: 'danger', title: say('It did not work') } as const

  // Main holds the session while the crop goes out. The person paused nothing.
  if (
    input.sending &&
    snapshot?.state === 'paused_human' &&
    snapshot.pauseReason === 'pointingEnded'
  )
    return { ...working, title: say('Sending the crop'), action: null }
  if (!snapshot)
    return { ...(refused ? failed : idlePart(input, null, say)), action: null, end: 'close' }
  switch (snapshot.state) {
    case 'pointing':
      return {
        ...working,
        title: say('Pointing'),
        detail: say('Click what you want, or drag over an area. Esc leaves.'),
      }
    case 'observing':
      return { ...working, title: say('Looking'), detail: update.step }
    case 'acting':
      return {
        ...working,
        title: say(DOING[snapshot.action]),
        detail: update.step ?? snapshot.overlay.appName,
      }
    case 'awaiting_approval':
    case 'confirming_crop':
      return { ...asking, detail: say('Answer below.') }
    case 'paused_human':
      return pausedPart(snapshot, input, say)
    case 'error':
      return failed
    case 'stopped':
      return {
        mascot: 'dormindo',
        tone: 'neutral',
        title: say('Finished'),
        action: null,
        end: 'close',
      }
    case 'idle':
      return idlePart(input, update.step, say)
  }
}

export function barView(input: BarInput): BarView {
  const { snapshot, live, refused, update = NO_ACTIVITY, language = skyLanguage() } = input
  const say = (key: SkyKey, vars?: Record<string, string>) => sky(key, vars, language)
  const part = partOf(input, say)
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
  const title = spoken ? say('{action}… say “stop”', { action: part.title }) : part.title
  const short = ending
    ? say(THING[ending.what])
    : needs
      ? say('I need you')
      : (part.short ?? part.title)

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
      ? ({ mascot: 'precisa-resposta', tone: 'attention', running: false, detail: null } as const)
      : {}),
    ...(job.replacesDetail && { detail: null, ...(toClose && { tone: 'warning' }) }),
    ...(goesOn ? { detail: say('Esc twice pauses. Stop ends it.') } : {}),
    ...(needs
      ? {
          mascot: 'precisa-resposta',
          tone: 'attention',
          // Right after it ran out, the notice below says it, with the button that closes both.
          detail: needs === missed && expired ? null : needs,
        }
      : {}),
    title: needs || ending ? short : title,
    short,
    onAir,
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
      Boolean(update.point?.problem ?? update.point?.lesson) ||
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

/** The bar already says the state, so its body keeps only failures, and hints only while open. */
export function barBodyView<V extends { notice: { kind: string } | null }>(view: V, open: boolean) {
  return {
    ...view,
    notice: view.notice?.kind === 'error' ? view.notice : null,
    ...(open ? {} : { hint: null, summary: null, evidence: null }),
  }
}
