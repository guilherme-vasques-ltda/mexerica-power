// A command line split the way a shell would run it: the words of each simple command, what
// feeds it (a pipe, a here-document), and the text of every command nested inside it
// (`$(...)`, backticks), so a rule sees `echo $(rm -rf /)` as the rm it runs. A value the shell
// fills in when it runs is marked, since nobody can read it here.

/** In a word, a value the shell fills in: a variable or a parameter. */
export const VARIABLE = '\u0001'
/** In a word, the output of another command: `$(...)`, backticks, `<(...)`. */
export const SUBSTITUTION = '\u0002'

export type ShellCommand = {
  words: string[]
  /** The command reads the output of the one before it. */
  piped: boolean
  /** What a here-document or here-string hands it. */
  stdin?: string
}

export type ShellLine = { commands: ShellCommand[]; nested: string[] }

const SEPARATORS = new Set([';', '&', '\n', '\r', '(', ')'])
const HEREDOC = /^<<(-?)[ \t]*(['"]?)([^\s'";&|<>()]+)\2/u

export const unreadable = (word: string) => word.includes(VARIABLE) || word.includes(SUBSTITUTION)

/** Whether a word is a bundle of short options that holds this letter, like `-rf` for `r`. */
export const shortOption = (word: string, letter: string) =>
  /^-[a-z]+$/iu.test(word) && word.slice(1).toLowerCase().includes(letter)

function closing(line: string, open: number): number {
  let depth = 0

  for (let i = open; i < line.length; i += 1) {
    if (line[i] === '(') depth += 1
    if (line[i] === ')' && --depth === 0) return i
  }

  return line.length
}

type Expansion = { text: string; end: number; nested?: string }

/** The `$` at `at`: `$HOME` at the start of a word reads as `~`. */
function dollar(line: string, at: number, wordStart: boolean): Expansion {
  const next = line[at + 1] ?? ''

  if (next === '(') {
    const end = closing(line, at + 1)

    return { text: SUBSTITUTION, end: end + 1, nested: line.slice(at + 2, end) }
  }
  if (next === '{') {
    const close = line.indexOf('}', at + 2)
    const end = close === -1 ? line.length : close + 1
    const home = wordStart && line.slice(at + 2, close) === 'HOME'

    return { text: home ? '~' : VARIABLE, end }
  }
  if (next === "'") {
    const close = line.indexOf("'", at + 2)

    return { text: VARIABLE, end: close === -1 ? line.length : close + 1 }
  }
  const name = /^[A-Za-z_]\w*/u.exec(line.slice(at + 1))?.[0]

  if (name)
    return { text: wordStart && name === 'HOME' ? '~' : VARIABLE, end: at + 1 + name.length }
  if (/[\d@*#?$!-]/u.test(next)) return { text: VARIABLE, end: at + 2 }

  return { text: '$', end: at + 1 }
}

/** `escapes`: a backslash escapes the next character (POSIX); off, it is a plain character (Windows). */
export function shellWords(line: string, escapes = true): ShellLine {
  const commands: ShellCommand[] = []
  const nested: string[] = []
  const heredocs: { delimiter: string; strip: boolean; command: ShellCommand }[] = []
  let command: ShellCommand = { words: [], piped: false }
  let word = ''
  let started = false

  const endWord = () => {
    if (started) command.words.push(word)
    word = ''
    started = false
  }
  const endCommand = (nextPiped = false) => {
    endWord()
    if (command.words.length > 0) commands.push(command)
    command = { words: [], piped: nextPiped }
  }
  const add = (text: string) => {
    word += text
    started = true
  }
  const expand = (at: number) => {
    const found = dollar(line, at, word === '')

    if (found.nested !== undefined) nested.push(found.nested)
    add(found.text)

    return found.end
  }
  const backtick = (at: number) => {
    const close = line.indexOf('`', at + 1)
    const end = close === -1 ? line.length : close

    nested.push(line.slice(at + 1, end))
    add(SUBSTITUTION)

    return end + 1
  }
  /** After a line that opened here-documents, their bodies, up to each delimiter line. */
  const bodies = (from: number) => {
    let at = from

    for (const doc of heredocs.splice(0)) {
      const lines: string[] = []

      while (at < line.length) {
        const next = line.indexOf('\n', at)
        const end = next < 0 ? line.length : next
        const text = line.slice(at, end).replace(/\r$/u, '')

        at = end + 1
        if ((doc.strip ? text.trimStart() : text) === doc.delimiter) break
        lines.push(text)
      }
      doc.command.stdin = lines.join('\n')
    }

    return at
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
    if (char === "'") {
      const close = line.indexOf("'", i + 1)
      const end = close === -1 ? line.length : close

      add(line.slice(i + 1, end))
      i = end + 1
      continue
    }
    if (char === '"') {
      add('')
      i += 1
      while (i < line.length && line[i] !== '"') {
        const inner = line.charAt(i)

        if (inner === '\\' && /["\\$`\n]/u.test(line[i + 1] ?? '')) {
          if (line[i + 1] !== '\n') add(line.charAt(i + 1))
          i += 2
        } else if (inner === '$') i = expand(i)
        else if (inner === '`') i = backtick(i)
        else {
          add(inner)
          i += 1
        }
      }
      i += 1
      continue
    }
    if (char === '`') {
      i = backtick(i)
      continue
    }
    if (char === '$') {
      i = expand(i)
      continue
    }
    if ((char === '<' || char === '>') && line[i + 1] === '(') {
      const end = closing(line, i + 1)

      endWord()
      nested.push(line.slice(i + 2, end))
      add(SUBSTITUTION)
      endWord()
      i = end + 1
      continue
    }
    if (char === '<' && line.startsWith('<<<', i)) {
      endWord()
      command.words.push('<<<')
      i += 3
      continue
    }
    const heredoc = char === '<' ? HEREDOC.exec(line.slice(i)) : null

    if (heredoc) {
      endWord()
      command.words.push('<<')
      heredocs.push({ delimiter: heredoc[3] ?? '', strip: heredoc[1] === '-', command })
      i += heredoc[0].length
      continue
    }
    if (char === '|') {
      const or = line[i + 1] === '|'

      endCommand(!or)
      i += or || line[i + 1] === '&' ? 2 : 1
      continue
    }
    if (char === '\n' && heredocs.length > 0) {
      endCommand()
      i = bodies(i + 1)
      continue
    }
    if (SEPARATORS.has(char)) {
      endCommand()
      i += 1
      continue
    }
    if (char === '>' && line[i + 1] === '&') {
      endWord()
      command.words.push('>&')
      i += 2
      continue
    }
    if (char === '>' || char === '<') {
      endWord()
      command.words.push(char)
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

/** The program a word names: `/bin/rm` and `RM.EXE` both read as `rm`. */
export function program(word: string): string {
  return (word.split(/[\\/]/u).pop() ?? '').toLowerCase().replace(/\.exe$/u, '')
}
