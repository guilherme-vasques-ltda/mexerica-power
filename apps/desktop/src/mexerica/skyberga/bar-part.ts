// What the bar says in each state of the session, before questions and results are added to it.
import { workInCourse } from '../../../../../packages/skyberga/src/bar.ts'
import { DOING } from './bar-words.ts'
import { COMES_BACK } from './live-view.ts'

import type { BarUpdate } from '../../../../../packages/skyberga/src/bar.ts'
import type { BarInput, BarView } from './bar-view.ts'
import type { SessionSnapshot } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { HudLive } from './useHudLive.ts'

type Told = BarInput & { update: BarUpdate }

export const sending = (live: HudLive | undefined, medium: 'mic' | 'screen') =>
  live?.view.media.some(({ kind, state }) => kind === medium && state === 'live') ?? false

export type Part = Pick<BarView, 'mascot' | 'phase' | 'tone' | 'title'> & Partial<BarView>

function pausedPart(
  snapshot: Extract<SessionSnapshot, { state: 'paused_human' }>,
  { live, update }: Told,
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
    phase: secure || unsure ? 'asking' : 'paused',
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
  { live, recording, thinking }: Told,
  step: string | null,
  say: (key: SkyKey) => string,
): Part {
  const phase = live?.view.phase
  const busy = { mascot: 'livre', tone: 'brand', running: true } as const

  // Between two steps of the same work it is still working.
  if (step)
    return {
      ...busy,
      mascot: 'trabalhando',
      phase: 'working',
      title: say('Working'),
      detail: step,
    }
  if (phase === 'connecting')
    return { ...busy, phase: 'understanding', tone: 'neutral', title: say('Getting ready') }
  if (phase === 'speaking') return { ...busy, phase: 'speaking', title: say('Speaking') }
  if (recording || (phase === 'listening' && sending(live, 'mic')))
    return { ...busy, phase: 'listening', title: say('Listening') }
  if (thinking) return { ...busy, phase: 'understanding', title: say('Understanding') }

  return {
    mascot: 'livre',
    phase: 'ready',
    tone: 'neutral',
    title: say('Ready'),
    detail: say('Tell me what to do.'),
  }
}

export function partOf(input: Told, say: (key: SkyKey) => string): Part {
  const { snapshot, refused, update } = input
  const asking = {
    mascot: 'precisa-resposta',
    phase: 'asking',
    tone: 'attention',
    title: say('I need you'),
  } as const
  const working = {
    mascot: 'trabalhando',
    phase: 'working',
    tone: 'brand',
    running: true,
    title: say('Working'),
  } as const
  const failed = {
    mascot: 'erro',
    phase: 'failed',
    tone: 'danger',
    title: say('It did not work'),
  } as const

  // Main holds the session while the crop goes out. The person paused nothing.
  if (
    input.sending &&
    snapshot?.state === 'paused_human' &&
    snapshot.pauseReason === 'pointingEnded'
  )
    return { ...working, detail: say('Sending the crop'), action: null }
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
      return { ...working, detail: update.step ?? say('Looking') }
    case 'acting':
      return {
        ...working,
        detail: update.step ?? `${say(DOING[snapshot.action])} · ${snapshot.overlay.appName}`,
      }
    case 'awaiting_approval':
    case 'confirming_crop':
      return asking
    case 'paused_human':
      return pausedPart(snapshot, input, say)
    case 'error':
      return failed
    case 'stopped':
      return {
        mascot: 'dormindo',
        phase: 'ended',
        tone: 'neutral',
        title: say('Stopped'),
        action: null,
        end: 'close',
      }
    case 'idle':
      return idlePart(input, update.step, say)
  }
}
