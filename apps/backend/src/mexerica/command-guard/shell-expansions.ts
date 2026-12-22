// What the shell fills in while it reads a line: variables, the output of nested commands,
// and the start of a here-document. A value filled in when the line runs is marked, since
// nobody can read it here; the text of each nested command is kept so it is read too.

/** In a word, a value the shell fills in: a variable or a parameter. */
export const VARIABLE = '\u0001'
/** In a word, the output of another command: `$(...)`, backticks, `<(...)`. */
export const SUBSTITUTION = '\u0002'

/** At the start of a word, a temporary folder, or nothing when its variable is not set. */
export const TEMPORARY = '\u0004'
/** At the start of a word, the folder the command runs in. */
export const WORKING = '\u0005'

const MARKS = [VARIABLE, SUBSTITUTION, TEMPORARY, WORKING]

export const unreadable = (word: string) => MARKS.some((mark) => word.includes(mark))

/** What a variable, or `$(pwd)`, stands for when it names a known folder. */
export type KnownFolders = ReadonlyMap<string, string>

/** Where the parenthesis opened at `open` closes, or the end of the line. */
export function closing(line: string, open: number): number {
  let depth = 0

  for (let i = open; i < line.length; i += 1) {
    if (line[i] === '(') depth += 1
    if (line[i] === ')' && --depth === 0) return i
  }

  return line.length
}

export type Expansion = { text: string; end: number; nested?: string; open?: boolean }

/** The `$` at `at`: `$HOME` at the start of a word reads as `~`. */
export function dollar(
  line: string,
  at: number,
  wordStart: boolean,
  known: KnownFolders = new Map(),
): Expansion {
  const next = line[at + 1] ?? ''
  const profile = wordStart ? /^env:USERPROFILE(?=[\\/]|["'\s]|$)/iu.exec(line.slice(at + 1)) : null

  if (profile) return { text: '~', end: at + 1 + profile[0].length }

  if (next === '(') {
    const end = closing(line, at + 1)

    const nested = line.slice(at + 2, end)
    const pwd = wordStart && /^\s*pwd(?:\s+-[LP])?\s*$/u.test(nested) && known.get('$(pwd)')

    return {
      text: pwd || SUBSTITUTION,
      end: end + 1,
      nested,
      open: end === line.length,
    }
  }
  if (next === '{' || next === "'") {
    const close = line.indexOf(next === '{' ? '}' : "'", at + 2)
    const inside = wordStart && next === '{' ? line.slice(at + 2, close) : ''
    const [, name = '', fallback] = /^(\w+)(:?-\/tmp\/?)?$/u.exec(inside) ?? []
    const folder = known.get(name)
    const read = fallback === undefined || folder === TEMPORARY ? folder : undefined

    return {
      text: inside === 'HOME' ? '~' : (read ?? VARIABLE),
      end: close === -1 ? line.length : close + 1,
      open: close === -1,
    }
  }
  const name = /^[A-Za-z_]\w*/u.exec(line.slice(at + 1))?.[0]

  if (name)
    return {
      text: (wordStart && (name === 'HOME' ? '~' : known.get(name))) || VARIABLE,
      end: at + 1 + name.length,
    }
  if (/[\d@*#?$!-]/u.test(next)) return { text: VARIABLE, end: at + 2 }

  return { text: '$', end: at + 1 }
}

const HEREDOC = /^<<(-?)[ \t]*((?:[^\s;&|<>()'"\\]|\\.|'[^']*'|"[^"]*")+)/su

export type HeredocStart = { length: number; delimiter: string; strip: boolean; expands: boolean }

/** A here-document opened at the start of `text`: its delimiter with the quotes taken off. */
export function heredocStart(text: string): HeredocStart | null {
  const found = HEREDOC.exec(text)
  const raw = found?.[2]

  if (!found || raw === undefined) return null
  const delimiter = raw.replace(/\\(.)|'([^']*)'|"([^"]*)"/gsu, (_, a, b, c) =>
    String(a ?? b ?? c ?? ''),
  )

  return {
    length: found[0].length,
    delimiter,
    strip: found[1] === '-',
    expands: !/['"\\]/u.test(raw),
  }
}

/** The commands nested in the body of a here-document the shell expands. */
export function substitutions(text: string): string[] {
  const found: string[] = []

  let at = 0

  while (at < text.length) {
    let end = at

    if (text[at] === '\\') end = at + 1
    else if (text.startsWith('$(', at)) {
      end = closing(text, at + 1)
      found.push(text.slice(at + 2, end))
    } else if (text[at] === '`') {
      const close = text.indexOf('`', at + 1)

      end = close === -1 ? text.length : close
      found.push(text.slice(at + 1, end))
    }
    at = end + 1
  }

  return found
}
