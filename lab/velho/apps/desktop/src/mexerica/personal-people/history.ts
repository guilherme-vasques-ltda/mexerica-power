import type { PersonLogEntry } from './contract'

/** The server keeps the newest lines only; a line is a short dated fact. */
export const MAX_HISTORY = 30
export const MAX_HISTORY_TEXT = 400

export function historyLine(text: string, at = new Date()): PersonLogEntry {
  return { id: crypto.randomUUID(), at: at.toISOString(), text: text.trim() }
}

/** The history with one more line at the end, kept to the newest lines the server keeps. */
export function withLine(log: readonly PersonLogEntry[] | undefined, line: PersonLogEntry) {
  return [...(log ?? []), line].slice(-MAX_HISTORY)
}

export function conversationHref(teamId: string, sessionId: string) {
  return `/teams/${encodeURIComponent(teamId)}/agent/${encodeURIComponent(sessionId)}`
}
