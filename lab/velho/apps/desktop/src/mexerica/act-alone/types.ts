// What Berga and the Bots do without asking because it can be undone (MEP-1707).

export const ALONE_KINDS = ['note', 'person', 'bot_face', 'rename', 'task'] as const
export type AloneKind = (typeof ALONE_KINDS)[number]

/** A value that was replaced, as the person saw it before and after. */
export type Change = { field: string; from: string; to: string }

/** `kinds`: what the server lets the person choose; one from before My tasks refuses that switch. */
export type AloneSettings = { off: boolean; ask: AloneKind[]; kinds: AloneKind[] }
export type AloneChange = { off: boolean } | { kind: AloneKind; ask: boolean }

export type AloneOperation =
  | { kind: 'alone' }
  | { kind: 'setAlone'; change: AloneChange }
  | { kind: 'action'; id: string }
  | { kind: 'undoAction'; id: string }

export const ACTION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu
