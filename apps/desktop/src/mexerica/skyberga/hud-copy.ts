// Which words and which buttons each pause and each error gets. One table per kind, so a new
// reason or error code is a compile error here until it has honest text.
import type { CommandError, SessionSnapshot } from './bridge.ts'
import type { SkyKey } from './copy.ts'

/** A button inside a notice. The panel reports the click; the host decides what it opens. */
export type HudAction =
  | 'resume'
  | 'endSession'
  | 'retry'
  | 'dismiss'
  | 'openSettings'
  | 'testKey'
  | 'protectedApps'
  | 'askWithText'

type PauseReason = Extract<SessionSnapshot, { state: 'paused_human' }>['pauseReason']

const BY_YOU: SkyKey = 'Paused by you'

export const PAUSE_COPY: Record<PauseReason, { title: SkyKey; line: SkyKey }> = {
  manual: { title: BY_YOU, line: 'You paused.' },
  takeover: { title: BY_YOU, line: 'You took over.' },
  mouse: { title: BY_YOU, line: 'You moved the mouse.' },
  keyboard: { title: BY_YOU, line: 'You used the keyboard.' },
  pointing: { title: BY_YOU, line: 'You started pointing.' },
  pointingEnded: {
    title: BY_YOU,
    line: 'You finished pointing. I did not pick up where I left off.',
  },
  escape: { title: BY_YOU, line: 'You pressed Esc.' },
  approvalDeclined: { title: BY_YOU, line: 'Declined. Nothing was done.' },
  approvalExpired: { title: 'Paused', line: 'The approval expired. Nothing was done.' },
  secureInput: { title: 'Password field in focus', line: 'I do not look or type here.' },
  tapLost: {
    title: 'I lost the safety signal',
    line: 'Without it I cannot tell when you take over, so I stopped.',
  },
  disconnected: {
    title: 'I lost the connection to the Mac',
    line: 'I stopped to be safe. If something was under way, check it in the app.',
  },
}

/** Pauses with a cause outside the panel, and what has to happen before Resume works. */
export const RESUME_BLOCKERS: Partial<Record<PauseReason, SkyKey>> = {
  secureInput: 'Leave the password field to resume.',
  tapLost: 'Resume comes back when the signal does.',
  disconnected: 'Resume comes back when the connection does.',
}

type ErrorCopy = { title: SkyKey; lines: SkyKey[]; actions: HudAction[] }

const STALE: ErrorCopy = {
  title: 'That request is no longer valid',
  lines: ['The session changed while the request was on its way. Nothing was done.'],
  actions: ['retry'],
}
const WITHOUT_JEV: SkyKey = 'I carry on without Jev and stop when in doubt.'

const NO_SWITCH: SkyKey = 'I did not switch to another source: that choice is yours alone.'

/**
 * The four ways Gemini Decisions or OpenAI Decisions can fail, each with its own words. None
 * of them moves to another source.
 */
function directErrors(name: {
  missing: SkyKey
  refused: SkyKey
  silent: SkyKey
  failed: SkyKey
}): Record<'missing_key' | 'invalid_key' | 'unavailable' | 'failed', ErrorCopy> {
  return {
    missing_key: {
      title: name.missing,
      lines: ['Add a key in Settings, or choose another source there.', NO_SWITCH, WITHOUT_JEV],
      actions: ['openSettings'],
    },
    invalid_key: {
      title: name.refused,
      lines: ['Check the key in Settings.', NO_SWITCH, WITHOUT_JEV],
      actions: ['testKey', 'openSettings'],
    },
    unavailable: {
      title: name.silent,
      lines: [NO_SWITCH, WITHOUT_JEV],
      actions: ['retry', 'openSettings'],
    },
    failed: {
      title: name.failed,
      lines: [
        'The answer did not come in a form I can trust, so I did not use it.',
        NO_SWITCH,
        WITHOUT_JEV,
      ],
      actions: ['retry', 'openSettings'],
    },
  }
}

const GEMINI = directErrors({
  missing: 'Gemini Decisions has no key',
  refused: 'Google refused the Gemini key',
  silent: 'Gemini Decisions is not responding',
  failed: 'Gemini Decisions could not decide',
})
const OPENAI = directErrors({
  missing: 'OpenAI Decisions has no key',
  refused: 'OpenAI refused the key',
  silent: 'OpenAI Decisions is not responding',
  failed: 'OpenAI Decisions could not decide',
})

export const ERROR_COPY: Record<CommandError, ErrorCopy> = {
  gemini_missing_key: GEMINI.missing_key,
  gemini_invalid_key: GEMINI.invalid_key,
  gemini_unavailable: GEMINI.unavailable,
  gemini_failed: GEMINI.failed,
  openai_missing_key: OPENAI.missing_key,
  openai_invalid_key: OPENAI.invalid_key,
  openai_unavailable: OPENAI.unavailable,
  openai_failed: OPENAI.failed,
  busy_session: {
    title: 'This Mac is already in use',
    lines: ['Another conversation is using Skyberga on this Mac. I do not take anyone’s turn.'],
    actions: ['retry'],
  },
  busy_human: {
    title: 'You are using the Mac',
    lines: ['I wait for you to finish. Ask again whenever you like.'],
    actions: ['retry'],
  },
  policy_denied: {
    title: 'I do not act in this app',
    lines: ['This app is protected. Here I do not read the screen, point or act.'],
    actions: ['protectedApps'],
  },
  forbidden_surface: {
    title: 'This is protected',
    lines: ['I captured nothing. You can still ask with text.'],
    actions: ['askWithText', 'protectedApps'],
  },
  secure_input: {
    title: 'Password field in focus',
    lines: ['I do not look or type here.', 'Leave the password field to resume.'],
    actions: ['retry', 'endSession'],
  },
  tap_lost: {
    title: 'I lost the safety signal',
    lines: ['Without it I cannot tell when you take over, so I stopped.'],
    actions: ['retry', 'endSession'],
  },
  comm_error: {
    title: 'I lost the connection to the Mac',
    lines: ['I stopped to be safe. If something was under way, check it in the app.'],
    actions: ['retry', 'endSession'],
  },
  byok_unavailable: {
    title: 'Your own key is not responding',
    lines: ['I did not switch to Mexerica Cloud: that choice is yours alone.', WITHOUT_JEV],
    actions: ['testKey', 'openSettings'],
  },
  cloud_unavailable: {
    title: 'Mexerica Cloud is not responding',
    lines: ['I did not use your own key: that choice is yours alone.', WITHOUT_JEV],
    actions: ['retry', 'openSettings'],
  },
  budget_exhausted: {
    title: 'Monthly limit reached',
    lines: [WITHOUT_JEV, 'I did not use your own key: that choice is yours alone.'],
    actions: ['openSettings'],
  },
  consent_required: {
    title: 'Your permission is missing',
    lines: [
      'To choose between similar targets I need to send screen labels to Jev. Without it, I decide only with what this Mac resolves.',
    ],
    actions: ['openSettings'],
  },
  approval_expired: {
    title: 'The approval expired',
    lines: ['Nothing was done. Ask again.'],
    actions: ['dismiss'],
  },
  approval_invalid: {
    title: 'The approval is no longer valid',
    lines: ['Nothing was done. Ask again.'],
    actions: ['retry'],
  },
  target_changed: {
    title: 'I could not go on',
    lines: [
      'The window was not as I expected at this step, so I stopped there. Check the app before asking again.',
    ],
    actions: ['retry'],
  },
  target_not_found: {
    title: 'Which one do you mean?',
    lines: ['That label or app was not found in the active window.'],
    actions: ['retry'],
  },
  target_ambiguous: {
    title: 'Which one do you mean?',
    lines: ['More than one matching label was found on screen. Be more specific.'],
    actions: ['retry'],
  },
  cancelled: {
    title: 'Action cancelled',
    lines: ['I stopped before finishing. Check in the app whether something was left half done.'],
    actions: ['retry', 'endSession'],
  },
  driver_error: {
    title: 'I could not act',
    lines: ['Controlling the Mac failed. Check in the app whether something was left half done.'],
    actions: ['retry', 'endSession'],
  },
  verification_failed: {
    title: 'I could not confirm',
    lines: ['I acted, but could not confirm the result. Check in the app before going on.'],
    actions: ['retry', 'endSession'],
  },
  invalid_command: STALE,
  stale_generation: STALE,
}
