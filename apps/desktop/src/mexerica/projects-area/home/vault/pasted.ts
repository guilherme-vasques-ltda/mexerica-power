// Reads several keys pasted at once, one NAME=value a line, as in an .env file (MEP-3041). It happens
// on this computer; a line it does not understand is told by its number, never by what it says.

export type Pasted = {
  keys: { name: string; value: string }[]
  /** Names written more than once: which value is right is not guessed. */
  repeated: string[]
  /** The numbers of the lines that are not NAME=value. */
  unread: number[]
}

const LINE = /^(?:export\s+)?([A-Za-z0-9][A-Za-z0-9._-]{0,127})\s*=(.*)$/u

function valueOf(raw: string): string | null {
  const text = raw.trim()
  const quote = text[0]

  // Whether what follows a # is a comment or the value is not guessed.
  if (quote !== '"' && quote !== "'") return !text || /\s#/u.test(text) ? null : text
  const end = text.lastIndexOf(quote)
  const after = text.slice(end + 1).trim()

  // An open quote goes on in the next lines, and a comment is not part of the value.
  return end > 1 && (after === '' || after.startsWith('#')) ? text.slice(1, end) : null
}

export function readPasted(text: string): Pasted {
  const found = new Map<string, string>()
  const repeated = new Set<string>()
  const unread: number[] = []

  for (const [at, raw] of text.split(/\r?\n/u).entries()) {
    const line = raw.trim()

    if (!line || line.startsWith('#')) continue
    const match = LINE.exec(line)
    const name = match?.[1] ?? ''
    const value = match ? valueOf(match[2] ?? '') : null

    if (value === null) unread.push(at + 1)
    else if (found.has(name)) repeated.add(name)
    else found.set(name, value)
  }

  return {
    keys: [...found].flatMap(([name, value]) => (repeated.has(name) ? [] : [{ name, value }])),
    repeated: [...repeated],
    unread,
  }
}
