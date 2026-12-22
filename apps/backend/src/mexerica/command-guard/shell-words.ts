// A command line split the way a shell would run it: the words of each simple command, what
// feeds it (a pipe, a here-document, a here-string), and the text of every command nested
// inside it (`$(...)`, backticks), so a rule sees `echo $(rm -rf /)` as the rm it runs. The
// line is also read for whether the shell would wait for more of it: an open quote, block or
// here-document, a trailing backslash or operator.
import { SUBSTITUTION, closing, dollar, heredocStart, substitutions } from './shell-expansions'

import type { KnownFolders } from './shell-expansions'

export type ShellCommand = {
  words: string[]
  /** The command reads the output of the one before it. */
  piped: boolean
  /** It runs only when the one before it succeeded, and nothing else led to it: `cd x && rm`. */
  narrows: boolean
  /** What a here-document or here-string hands it. */
  stdin?: string
}

export type ShellLine = { commands: ShellCommand[]; nested: string[]; open: boolean }

/** POSIX shells escape with a backslash, Windows ones do not; `#` starts a comment, or not (zsh). */
export type Reading = { escapes: boolean; comments: boolean; known?: KnownFolders }

export const READINGS: readonly Reading[] = [true, false].flatMap((escapes) =>
  [true, false].map((comments) => ({ escapes, comments })),
)

const SEPARATORS = new Set([';', '&', '\n', '\r', '(', ')'])
const OPERATORS = new Set(['|', '||', '&&'])
const OPENERS = new Set(['if', 'case', 'for', 'while', 'until', 'select'])
const CLOSERS = new Set(['fi', 'esac', 'done'])
/** After these the next word may still be a keyword: `then if`, `! while`. */
const BEFORE_KEYWORD = new Set(['then', 'do', 'else', 'elif', '!', 'time', 'if', 'while', 'until'])

export function shellWords(
  line: string,
  reading: Reading = { escapes: true, comments: false },
): ShellLine {
  const { escapes, comments, known } = reading
  const commands: ShellCommand[] = []
  const nested: string[] = []
  const heredocs: { delimiter: string; strip: boolean; expands: boolean; command: ShellCommand }[] =
    []
  let command: ShellCommand = { words: [], piped: false, narrows: false }
  let word = ''
  let started = false
  let quotedWord = false
  let keyword = true
  let open = false
  let events: string[] = []
  let pure = true
  let depth = 0
  let blocks = 0
  let brackets = 0

  const push = (text: string) => {
    if (command.words.length === 0) {
      command.narrows = pure && events.length === 1 && events[0] === '&&'
      events = []
    }
    command.words.push(text)
  }
  const endWord = () => {
    if (started && !quotedWord) {
      if (word === '{' || (keyword && OPENERS.has(word))) blocks += 1
      else if (word === '}' || (keyword && CLOSERS.has(word))) blocks = Math.max(0, blocks - 1)
      else if (keyword && word === '[[') brackets += 1
      else if (word === ']]') brackets = Math.max(0, brackets - 1)
    }
    if (started) {
      keyword = keyword && !quotedWord && (word === '{' || BEFORE_KEYWORD.has(word))
      push(word)
    }
    word = ''
    started = false
    quotedWord = false
  }
  const endCommand = (piped = false) => {
    endWord()
    const strings = command.words.filter((_, at) => command.words[at - 1] === '<<<')

    if (strings.length > 0) command.stdin = strings.join('\n')
    if (command.words.length > 0) commands.push(command)
    command = { words: [], piped, narrows: false }
    keyword = true
  }
  const event = (name: string) => {
    endCommand(name === '|')
    events.push(name)
    if (name === '(') depth += 1
    if (name === ')') depth = Math.max(0, depth - 1)
    if (name === '(') pure = true
    else if (name === ')' || name === '|' || name === '||') pure = false
    else if (name !== '&&') pure = true
  }
  const add = (text: string, isQuoted = false) => {
    word += text
    started = true
    quotedWord ||= isQuoted
  }
  const expand = (at: number) => {
    const found = dollar(line, at, word === '', known)

    if (found.nested !== undefined) nested.push(found.nested)
    open ||= found.open === true
    add(found.text, true)

    return found.end
  }
  const backtick = (at: number) => {
    const close = line.indexOf('`', at + 1)
    const end = close === -1 ? line.length : close

    open ||= close === -1
    nested.push(line.slice(at + 1, end))
    add(SUBSTITUTION, true)

    return end + 1
  }
  /** After a line that opened here-documents, their bodies, up to each delimiter line. */
  const bodies = (from: number) => {
    let at = from

    for (const doc of heredocs.splice(0)) {
      const lines: string[] = []
      let ended = false

      while (at < line.length && !ended) {
        const next = line.indexOf('\n', at)
        const end = next < 0 ? line.length : next
        const text = line.slice(at, end).replace(/\r$/u, '')

        at = end + 1
        ended = (doc.strip ? text.replace(/^\t+/u, '') : text) === doc.delimiter
        if (!ended) lines.push(text)
      }
      open ||= !ended
      const body = lines.join('\n')

      if (doc.expands) nested.push(...substitutions(body))

      doc.command.stdin = doc.command.stdin === undefined ? body : `${doc.command.stdin}\n${body}`
    }

    return at
  }

  let i = 0

  while (i < line.length) {
    const char = line.charAt(i)

    if (escapes && char === '\\') {
      const next = line[i + 1] ?? ''
      const join =
        next === '\r' && line[i + 2] === '\n' ? 3 : next === '\n' || next === '\r' ? 2 : 0

      if (join === 0 && next !== '') add(next, true)
      else open ||= i + (join || 1) >= line.length
      i += join || 2
      continue
    }
    if (char === "'") {
      const close = line.indexOf("'", i + 1)
      const end = close === -1 ? line.length : close

      open ||= close === -1
      add(line.slice(i + 1, end), true)
      i = end + 1
      continue
    }
    if (char === '"') {
      add('', true)
      i += 1
      while (i < line.length && line[i] !== '"') {
        const inner = line.charAt(i)

        if (escapes && inner === '\\' && /["\\$`\n]/u.test(line[i + 1] ?? '')) {
          if (line[i + 1] !== '\n') add(line.charAt(i + 1))
          i += 2
        } else if (inner === '$') i = expand(i)
        else if (inner === '`') i = backtick(i)
        else {
          add(inner)
          i += 1
        }
      }
      open ||= i >= line.length
      i += 1
      continue
    }
    if (comments && char === '#' && !started) {
      const end = line.indexOf('\n', i)

      i = end === -1 ? line.length : end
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

      open ||= end === line.length
      endWord()
      nested.push(line.slice(i + 2, end))
      add(SUBSTITUTION, true)
      endWord()
      i = end + 1
      continue
    }
    if (char === '<' && line.startsWith('<<<', i)) {
      endWord()
      push('<<<')
      i += 3
      continue
    }
    const heredoc = char === '<' ? heredocStart(line.slice(i)) : null

    if (heredoc) {
      endWord()
      push('<<')
      push(heredoc.delimiter)
      heredocs.push({ ...heredoc, command })
      i += heredoc.length
      continue
    }
    if (char === '|') {
      const or = line[i + 1] === '|'

      event(or ? '||' : '|')
      i += or || line[i + 1] === '&' ? 2 : 1
      continue
    }
    if (char === '&' && line[i + 1] === '&') {
      event('&&')
      i += 2
      continue
    }
    if (char === '&' && line[i + 1] === '>') {
      endWord()
      push('>')
      i += line[i + 2] === '>' ? 3 : 2
      continue
    }
    if (char === '\n' && heredocs.length > 0) {
      event('\n')
      i = bodies(i + 1)
      continue
    }
    if (SEPARATORS.has(char)) {
      event(char)
      i += 1
      continue
    }
    if (char === '>' && line[i + 1] === '&') {
      endWord()
      push('>&')
      i += 2
      continue
    }
    if (char === '>' || char === '<') {
      endWord()
      push(char)
      i += line[i + 1] === char ? 2 : 1
      continue
    }
    if (/\s/u.test(char)) endWord()
    else add(char)
    i += 1
  }
  endCommand()
  const last = events.filter((name) => name !== '\n' && name !== '\r').at(-1)

  open ||= heredocs.length > 0 || depth > 0 || blocks > 0 || brackets > 0
  open ||= (last !== undefined && OPERATORS.has(last)) || (!escapes && /\^\s*$/u.test(line))

  return { commands, nested, open }
}
