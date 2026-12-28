// The three modes of a session. Show me only points. Background and Act both act, so Settings has
// to allow them; choosing one is the person's yes, and main remembers it.
import type { SessionMode } from './bridge.ts'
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
