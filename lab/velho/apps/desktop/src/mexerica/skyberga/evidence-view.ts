// What the panel says about the last action after main checked it. Main sends closed codes
// only (`OBSERVED_SUMMARIES`, `ACTION_VIAS`); each has its sentence here and nothing else is
// ever drawn: no label, value or text read from the app. "Checked" is said only when main
// said `verified: true`. Anything short of that is said as what it is.
import {
  allowsActionVia,
  isActionVia,
  isObservedSummary,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import type { ActionVia, ObservedSummary } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { SessionSnapshot } from './bridge.ts'
import type { SkyKey } from './copy.ts'
import type { Say } from './describe.ts'

/** What was seen to change, as the end of "Checked: …". */
export const OBSERVED_COPY: Record<ObservedSummary, SkyKey> = {
  focus_changed: 'the focus moved',
  value_changed: 'the value changed',
  selection_changed: 'the selection changed',
  state_changed: 'the state changed',
  window_changed: 'the window changed',
  content_changed: 'the content changed',
  no_change: 'nothing changed',
  unconfirmed: 'the result could not be confirmed',
}

/** How the action was done, in the person's words. */
export const VIA_COPY: Record<ActionVia, SkyKey> = {
  'ax-press': 'I pressed the control directly, without the mouse.',
  'ax-focus': 'I put the focus on the control directly, without the mouse.',
  'ax-insert': 'I put the text in the field directly, without the keyboard.',
  'ax-value': 'I set the value of the field directly, without the keyboard.',
  'ax-confirm': 'I confirmed on the control directly, without the keyboard.',
  'pid-events': 'I sent clicks, keystrokes or scrolling only to that app, without your mouse.',
  'hid-events': 'I used the mouse and the keyboard of this Mac.',
  'paste-protected': 'I pasted into the app.',
}

export type HudEvidence = {
  /** `checked` only when main verified the effect. */
  kind: 'checked' | 'unchanged' | 'unconfirmed' | 'doing'
  title: string
  /** What to do about it, when the result is not confirmed. */
  advice: string | null
  /** How it was done. Null when main did not say, or said a way this mode does not allow. */
  how: string | null
}

type Evidence = Pick<SessionSnapshot, 'mode' | 'verified' | 'via' | 'observedSummary'>

function titleOf({ verified, observedSummary }: Evidence, say: Say): HudEvidence | null {
  // A value that is not one of the codes has no sentence, and is never a yes.
  if (observedSummary !== undefined && !isObservedSummary(observedSummary))
    return {
      kind: 'unconfirmed',
      title: say('I could not confirm the result.'),
      advice: say('Check it in the app before going on.'),
      how: null,
    }
  const seen = observedSummary === undefined ? null : say(OBSERVED_COPY[observedSummary])
  const check = say('Check it in the app before going on.')
  const unconfirmed = { kind: 'unconfirmed', advice: check, how: null } as const

  // Read before `verified`: the contract never pairs a yes with either of these two, and if
  // one came with it anyway, it is not a yes.
  if (observedSummary === 'no_change')
    return {
      kind: 'unchanged',
      title: say('Nothing changed after the action.'),
      advice: check,
      how: null,
    }
  if (observedSummary === 'unconfirmed')
    return { ...unconfirmed, title: say('I could not confirm the result.') }
  if (verified === true)
    return {
      kind: 'checked',
      title: seen ? say('Checked: {seen}.', { seen }) : say('Checked.'),
      advice: null,
      how: null,
    }
  // Something was seen, but main did not confirm it was the effect asked for.
  if (seen) return { ...unconfirmed, title: say('Not confirmed: {seen}.', { seen }) }
  if (verified === false) return { ...unconfirmed, title: say('I could not confirm the result.') }

  return null
}

/**
 * The evidence of a snapshot, or null when it carries none. In Show me nothing is ever done,
 * so nothing is reported. A way of acting the mode does not allow is never named.
 */
export function evidenceOf(snapshot: SessionSnapshot | null, say: Say): HudEvidence | null {
  if (!snapshot || snapshot.mode === 'show') return null
  const { mode, via } = snapshot
  const how = isActionVia(via) && allowsActionVia(mode, via) ? say(VIA_COPY[via]) : null
  const told = titleOf(snapshot, say)

  if (told) return { ...told, how }
  // Main named the way before the result is known: it is being done, not done.
  if (how) return { kind: 'doing', title: how, advice: null, how: null }

  return null
}
