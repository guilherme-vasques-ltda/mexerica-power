// The terminal tool presses Enter after each write, so a line the shell has not run yet (a
// trailing backslash, an open quote) goes on in the next write. A rule reads the whole line.

const open = new Map<string, string>()
const KEPT = 500
const LINE_CHARS = 8192
const LINE_ENDING = /(?:[\r\n]|\\[rn])$/u

function unfinished(line: string): boolean {
  let text = line

  while (LINE_ENDING.test(text)) text = text.replace(LINE_ENDING, '')

  if (/(?:^|[^\\])(?:\\\\)*\\$/u.test(text)) return true
  const unquoted = text.replace(/\\./gu, '').replace(/'[^']*'|"[^"]*"/gu, '')

  return unquoted.includes("'") || unquoted.includes('"')
}

/** The line this write ends, from the writes before it to one terminal that left it open. */
export function terminalLine(terminal: string, data: string): string {
  const before = open.get(terminal)
  const line = before === undefined ? data : `${before}\n${data}`

  open.delete(terminal)
  if (unfinished(line)) {
    open.set(terminal, line.slice(-LINE_CHARS))
    for (const oldest of open.keys()) {
      if (open.size <= KEPT) break
      open.delete(oldest)
    }
  }

  return line
}

/** How many open lines this replica keeps, for tests. */
export function terminalLinesKept(): number {
  return open.size
}
