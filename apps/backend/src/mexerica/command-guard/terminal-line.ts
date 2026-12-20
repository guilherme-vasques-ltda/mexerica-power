// The shared terminal keeps one shell per tab, so what a write runs depends on the writes
// before it: a line left open (a trailing backslash, an open quote) and the folder a `cd`
// moved to. Each terminal's state changes only once a write has reached it.

export type TerminalState = {
  /** The start of a line the shell has not run yet. */
  open?: string
  cwd?: string | null
}

/** At most this many terminals are followed; the oldest goes first. */
export const TERMINALS_KEPT = 500
const DROPPED_KEPT = 20 * TERMINALS_KEPT
const LINE_CHARS = 8192
const LINE_ENDING = /(?:[\r\n]|\\[rn])$/u

const terminals = new Map<string, TerminalState>()
/** Terminals whose state was dropped to keep the bound: their next write cannot be read. */
const dropped = new Set<string>()

export function unfinished(line: string): boolean {
  let text = line

  while (LINE_ENDING.test(text)) text = text.replace(LINE_ENDING, '')

  if (/(?:^|[^\\])(?:\\\\)*\\$/u.test(text)) return true
  const unquoted = text.replace(/\\./gu, '').replace(/'[^']*'|"[^"]*"/gu, '')

  return unquoted.includes("'") || unquoted.includes('"')
}

/** What a terminal's next write starts from; `lost` when it was dropped. */
export function terminalState(terminal: string): TerminalState & { lost?: true } {
  return dropped.has(terminal) ? { lost: true } : (terminals.get(terminal) ?? {})
}

/** The line a write ends, from the open line before it. */
export function lineOf(state: TerminalState, data: string): string {
  return state.open === undefined ? data : `${state.open}\n${data}`
}

/** Called once a write reached the terminal. */
export function saveTerminal(terminal: string, state: TerminalState): void {
  dropped.delete(terminal)
  terminals.delete(terminal)
  if (state.open === undefined && state.cwd === undefined) return
  terminals.set(terminal, {
    ...(state.open === undefined ? {} : { open: state.open.slice(-LINE_CHARS) }),
    ...(state.cwd === undefined ? {} : { cwd: state.cwd }),
  })
  for (const oldest of terminals.keys()) {
    if (terminals.size <= TERMINALS_KEPT) break
    terminals.delete(oldest)
    dropped.add(oldest)
  }
  for (const oldest of dropped) {
    if (dropped.size <= DROPPED_KEPT) break
    dropped.delete(oldest)
  }
}

/** How many terminals this replica follows, for tests. */
export function terminalLinesKept(): number {
  return terminals.size
}
