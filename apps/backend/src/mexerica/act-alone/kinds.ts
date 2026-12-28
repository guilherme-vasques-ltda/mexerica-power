// What Berga and the Bots may do without asking, because it can be undone (MEP-1707). Each kind has
// its own undo in undo.ts; nothing that deletes, publishes, sends, spends or widens access is here.
export const ALONE_KINDS = ['note', 'person', 'bot_face', 'rename', 'task'] as const
export type AloneKind = (typeof ALONE_KINDS)[number]

/** How long an action can be undone, and stays in the history. */
export const ALONE_DAYS = 30
