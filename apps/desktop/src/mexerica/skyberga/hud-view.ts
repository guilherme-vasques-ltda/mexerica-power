// What the panel shows for a snapshot. Pure: the panel keeps no state of its own beyond focus
// and the draft in its composer, so every state can be checked without rendering.
import { canResumeSession } from './bridge.ts'
import { actionPhrase, sayIn } from './describe.ts'
import { evidenceOf } from './evidence-view.ts'
import { ERROR_COPY, PAUSE_COPY, RESUME_BLOCKERS } from './hud-copy.ts'
import { jevOf } from './jev-view.ts'
import { DEFAULT_SHORTCUTS, shortcutText } from './shortcut-rules.ts'

import type { MexeriquinhaState } from '../mexeriquinhaState.ts'
import type { CommandError, SessionSnapshot } from './bridge.ts'
import type { SkyKey, SkyLanguage } from './copy.ts'
import type { Say } from './describe.ts'
import type { HudEvidence } from './evidence-view.ts'
import type { HudAction } from './hud-copy.ts'
import type { HudJev } from './jev-view.ts'

export type HudTone = 'neutral' | 'brand' | 'attention' | 'warning' | 'danger'

export type HudNotice = {
  kind: 'pause' | 'error'
  /** Pauses have a heading of their own; an error's heading is the panel title. */
  heading: string | null
  lines: string[]
  /** What is missing before Resume works again, when a pause is blocked. */
  note: string | null
  actions: HudAction[]
  resumeBlocked: boolean
}

export type HudSummary = { counts: string[]; uncertain: string | null }

export type HudView = {
  mascot: MexeriquinhaState
  tone: HudTone
  title: string
  subtitle: string
  /** The state line moves: Skyberga is acting right now. */
  running: boolean
  /** Stop while a session is alive; Close when there is nothing left to stop. */
  headerAction: 'stop' | 'close'
  modeLocked: boolean
  notice: HudNotice | null
  summary: HudSummary | null
  /** What came of the last action in a mode that acts, as main checked it. */
  evidence: HudEvidence | null
  hint: string | null
  jev: HudJev | null
}

export type HudOptions = {
  /** The Point and Ask combo, to name it in the hints. */
  pointShortcut?: string
  language?: SkyLanguage
}

type Part = Partial<HudView> & Pick<HudView, 'mascot' | 'tone' | 'title' | 'subtitle'>

const QUIET = {
  running: false,
  headerAction: 'stop',
  modeLocked: false,
  notice: null,
  summary: null,
  evidence: null,
  hint: null,
} as const

function errorNotice(error: CommandError, snapshot: SessionSnapshot | null, say: Say): HudNotice {
  const copy = ERROR_COPY[error]
  const lines = copy.lines.map((line) => say(line))

  // Say why the person's own key failed, never just that it did.
  if (error === 'byok_unavailable' && snapshot?.decision.source === 'byok') {
    const { availability } = snapshot.decision

    if (availability === 'missing_key') lines.unshift(say('The key is missing.'))
    if (availability === 'invalid_key') lines.unshift(say('TypeSafe refused the key.'))
    if (availability === 'offline') lines.unshift(say('TypeSafe did not answer.'))
  }

  return {
    kind: 'error',
    heading: null,
    lines,
    note: null,
    actions: copy.actions,
    resumeBlocked: false,
  }
}

function pausedPart(snapshot: Extract<SessionSnapshot, { state: 'paused_human' }>, say: Say): Part {
  const copy = PAUSE_COPY[snapshot.pauseReason]
  const blocker = RESUME_BLOCKERS[snapshot.pauseReason]
  const resumeBlocked = !canResumeSession(snapshot)

  return {
    mascot: 'livre',
    tone: 'warning',
    title: say(copy.title),
    subtitle: say(copy.line),
    notice: {
      kind: 'pause',
      heading: say('You are in control'),
      lines: [say('I never resume on my own.')],
      note: resumeBlocked ? say(blocker ?? 'Waiting for the Mac to be ready.') : null,
      actions: ['resume', 'endSession'],
      resumeBlocked,
    },
  }
}

function summaryOf(snapshot: Extract<SessionSnapshot, { state: 'stopped' }>, say: Say): HudSummary {
  const { shown, completed, approved, cancelled, uncertain } = snapshot.summary
  const count = (n: number, one: SkyKey, many: SkyKey) => say(n === 1 ? one : many, { n })
  const half = count(
    uncertain,
    '1 action may have been left half done. Check it in the app.',
    '{n} actions may have been left half done. Check them in the app.',
  )

  return {
    counts: [
      count(shown, '1 shown', '{n} shown'),
      count(completed, '1 done', '{n} done'),
      count(approved, '1 approved', '{n} approved'),
      count(cancelled, '1 cancelled', '{n} cancelled'),
    ],
    // Counted apart from what was verified as done: an unsure outcome is never rounded up.
    uncertain: uncertain > 0 ? half : null,
  }
}

function observingPart(snapshot: Extract<SessionSnapshot, { state: 'observing' }>, say: Say): Part {
  const { overlay } = snapshot
  const working = { mascot: 'trabalhando', tone: 'brand' } as const

  if (snapshot.activity !== 'highlighting' || !overlay)
    return {
      ...working,
      title: say('Looking at the screen'),
      subtitle: say('Finding what you asked for.'),
    }

  return {
    ...working,
    title: say('Showing where to click'),
    subtitle: say('{app} · the next step is “{target}”. You do it.', {
      app: overlay.appName,
      target: overlay.semantic.redactedLabel,
    }),
  }
}

function actingPart(snapshot: Extract<SessionSnapshot, { state: 'acting' }>, say: Say): Part {
  const action = actionPhrase(snapshot.action, snapshot.overlay.semantic.redactedLabel, say)
  const phase = {
    preparing: 'Getting ready: {action}.',
    dispatching: 'Doing now: {action}.',
    verifying: 'Checking the result: {action}.',
  } as const

  const background = snapshot.mode === 'background'

  return {
    mascot: 'trabalhando',
    tone: 'brand',
    title: say(background ? 'Acting in the background in {app}' : 'Acting in {app}', {
      app: snapshot.overlay.appName,
    }),
    subtitle: say(phase[snapshot.activity], { action }),
    running: true,
    // In the background the mouse and the keyboard stay with the person: using them is not a
    // way to take over, so the way out that is named is the one that always works.
    hint: say(
      background
        ? 'Your mouse and keyboard stay with you. Stop, or Esc twice, ends it.'
        : 'Move the mouse or type to take over.',
    ),
  }
}

function activePart(snapshot: SessionSnapshot, keys: string, say: Say): Part | null {
  switch (snapshot.state) {
    case 'pointing':
      return {
        mascot: 'trabalhando',
        tone: 'brand',
        title: say('Pointing'),
        subtitle: say('Release {keys} to check and ask.', { keys }),
        modeLocked: true,
      }
    case 'observing':
      return observingPart(snapshot, say)
    case 'acting':
      return actingPart(snapshot, say)
    case 'awaiting_approval':
      return {
        mascot: 'precisa-resposta',
        tone: 'attention',
        title: say('Waiting for your approval'),
        subtitle: say('Nothing happens without your yes.'),
      }
    case 'confirming_crop':
      return {
        mascot: 'precisa-resposta',
        tone: 'attention',
        title: say('Check before sending'),
        subtitle: say('Nothing has left this Mac yet.'),
        modeLocked: true,
      }
    case 'idle':
    case 'stopped':
    case 'error':
    case 'paused_human':
      return null
  }
}

function restingPart(snapshot: SessionSnapshot, keys: string, say: Say): Part {
  if (snapshot.state === 'paused_human') return pausedPart(snapshot, say)
  if (snapshot.state === 'stopped')
    return {
      mascot: 'dormindo',
      tone: 'neutral',
      title: say('Session ended'),
      subtitle: say('Nothing else will be done.'),
      headerAction: 'close',
      modeLocked: true,
      summary: summaryOf(snapshot, say),
    }
  if (snapshot.state === 'error') {
    return {
      mascot: 'erro',
      tone: 'danger',
      title: say(ERROR_COPY[snapshot.error].title),
      subtitle: '',
      modeLocked: true,
      notice: errorNotice(snapshot.error, snapshot, say),
    }
  }

  return {
    mascot: 'livre',
    tone: 'neutral',
    title: say('Ready to help'),
    subtitle: say('Hold {keys} and point, or write below.', { keys }),
  }
}

/** The whole panel for one snapshot. With no snapshot there is no session: nothing to stop. */
export function hudView(snapshot: SessionSnapshot | null, options: HudOptions = {}): HudView {
  const say = sayIn(options.language)
  const keys = shortcutText(
    options.pointShortcut ?? DEFAULT_SHORTCUTS.pointAndAsk,
    options.language,
  )

  if (!snapshot)
    return {
      ...QUIET,
      mascot: 'livre',
      tone: 'neutral',
      title: say('Ready to help'),
      subtitle: say('Hold {keys} and point, or write below.', { keys }),
      headerAction: 'close',
      modeLocked: true,
      jev: null,
    }
  const part = activePart(snapshot, keys, say) ?? restingPart(snapshot, keys, say)

  return { ...QUIET, ...part, evidence: evidenceOf(snapshot, say), jev: jevOf(snapshot, say) }
}

/** The panel when a command was refused and there is no session to show, as in a 409. */
export function refusedView(error: CommandError, options: HudOptions = {}): HudView {
  const say = sayIn(options.language)

  return {
    ...QUIET,
    mascot: 'erro',
    tone: 'danger',
    title: say(ERROR_COPY[error].title),
    subtitle: '',
    headerAction: 'close',
    modeLocked: true,
    notice: errorNotice(error, null, say),
    jev: null,
  }
}
