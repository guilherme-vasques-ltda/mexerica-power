// The three modes of a session and the question asked before one that acts is turned on.
// Show me only points. Background and Act both act, so both need Settings to allow it and a
// yes from the person, given for that mode and no other.
import {
  allowsSessionMode,
  hasExecutionGrant,
  isExecutionMode,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import type { ExecutionMode, SessionMode, SessionSnapshot } from './bridge.ts'
import type { SkyKey } from './copy.ts'

export type SkybergaMode = SessionMode

export const MODE_COPY: Record<SessionMode, { label: SkyKey; line: SkyKey }> = {
  show: { label: 'Show me', line: 'Points at the next step. You do it.' },
  background: {
    label: 'Background',
    line: 'Acts in the chosen window without touching your mouse.',
  },
  act: { label: 'Act', line: 'Moves the mouse and types for you.' },
}

/** What is said, once per Mac and per mode, before a mode that acts is first turned on. */
export const MODE_QUESTION: Record<ExecutionMode, { text: SkyKey; accept: SkyKey }> = {
  background: {
    text: 'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere, and stop everything with Esc twice.',
    accept: 'Turn Background on',
  },
  act: {
    text: 'In Act mode Skyberga moves the mouse and types for you. You take over by moving the mouse, and stop everything with Esc twice.',
    accept: 'Turn Act on',
  },
}

/** The question "turn this mode on?", bound to where it was asked. */
export type ModeQuestion = {
  sessionId: string
  generation: number
  /** The mode asked for. */
  mode: ExecutionMode
  /** The mode the session was in when it was asked. */
  from: SessionMode
}

// Who the person is and which Mac this is are main's to know. Here they are the same on both
// sides of the comparison, so only the session, its generation and the mode can differ.
const HERE = { deviceId: 'this-mac', userId: 'this-person', conversationId: 'this-panel' }

/**
 * The question that can be asked right now for `mode`, or null when it cannot: there is no
 * session, the mode does not act, the session is already in it, or Settings does not allow it.
 */
export function modeQuestion(
  snapshot: SessionSnapshot | null,
  mode: unknown,
  allowAct: unknown,
): ModeQuestion | null {
  if (!snapshot || !isExecutionMode(mode) || snapshot.mode === mode) return null
  if (!allowsSessionMode(mode, allowAct)) return null

  return {
    sessionId: snapshot.sessionId,
    generation: snapshot.generation,
    mode,
    from: snapshot.mode,
  }
}

/**
 * Whether a question asked earlier still stands where the panel is now. It is the rule main
 * holds a grant to: the same session, the same generation, the same mode that acts, and
 * Settings still allowing it. A yes given to a question that no longer stands counts for
 * nothing, and a yes to one mode is never a yes to the other.
 */
export function questionStands(
  asked: ModeQuestion | null,
  current: ModeQuestion | null,
  allowAct: unknown,
): boolean {
  if (!asked || asked.from !== current?.from) return false
  const { from: _was, ...requested } = asked
  const { from: _is, ...standing } = current

  return hasExecutionGrant({ ...HERE, ...standing }, { ...HERE, ...requested }, allowAct)
}
