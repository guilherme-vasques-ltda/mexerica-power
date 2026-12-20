// A command line split the way a shell would run it: the words of each simple command, and
// the text of every command nested inside it (`$(...)`, backticks, quoted scripts), so a
// rule sees `bash -c "rm -rf /"` as the rm it runs.

export type ShellLine = { commands: string[][]; nested: string[] }

const SEPARATORS = new Set([';', '&', '|', '\n', '\r', '(', ')'])
const REDIRECTS = new Set(['>', '<'])
const SCRIPT_LIKE = /[\s;&|`$]/u

/** `escapes`: a backslash escapes the next character (POSIX); off, it is a plain character (Windows). */
export function shellWords(line: string, escapes = true): ShellLine {
  const commands: string[][] = []
  const nested: string[] = []
  let words: string[] = []
  let word = ''
  let started = false

  const endWord = () => {
    if (started) words.push(word)
    word = ''
    started = false
  }
  const endCommand = () => {
    endWord()
    if (words.length > 0) commands.push(words)
    words = []
  }
  const add = (text: string) => {
    word += text
    started = true
  }

  let i = 0

  while (i < line.length) {
    const char = line.charAt(i)

    if (escapes && char === '\\') {
      const next = line[i + 1]

      if (next === '\r' && line[i + 2] === '\n') i += 3
      else if (next === '\n' || next === '\r') i += 2
      else {
        if (next !== undefined) add(next)
        i += 2
      }
      continue
    }
    if (char === "'" || char === '"') {
      const close = line.indexOf(char, i + 1)
      const end = close === -1 ? line.length : close
      const inner = line.slice(i + 1, end)

      if (SCRIPT_LIKE.test(inner)) nested.push(inner)
      add(char === '"' ? inner.replace(/\\(["\\$`])/gu, '$1') : inner)
      i = end + 1
      continue
    }
    if (char === '`') {
      const close = line.indexOf('`', i + 1)
      const end = close === -1 ? line.length : close

      nested.push(line.slice(i + 1, end))
      endCommand()
      i = end + 1
      continue
    }
    if (char === '$' && line[i + 1] === '(') {
      const end = closingParen(line, i + 1)

      nested.push(line.slice(i + 2, end))
      endCommand()
      i = end + 1
      continue
    }
    if (SEPARATORS.has(char)) {
      endCommand()
      i += 1
      continue
    }
    if (REDIRECTS.has(char)) {
      endWord()
      words.push(char)
      i += line[i + 1] === char ? 2 : 1
      continue
    }
    if (/\s/u.test(char)) endWord()
    else add(char)
    i += 1
  }
  endCommand()

  return { commands, nested }
}

function closingParen(line: string, open: number): number {
  let depth = 0

  for (let i = open; i < line.length; i += 1) {
    if (line[i] === '(') depth += 1
    if (line[i] === ')' && --depth === 0) return i
  }

  return line.length
}

/** The program a word names: `/bin/rm` and `RM.EXE` both read as `rm`. */
export function program(word: string): string {
  return (word.split(/[\\/]/u).pop() ?? '').toLowerCase().replace(/\.exe$/u, '')
}
