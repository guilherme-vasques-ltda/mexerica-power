// Code written on the command line for an interpreter (`python -c`, `node -e`). Its language is
// not read here, so code that can start a program or run more code asks, and so does a delete
// whose target is not written out or is a system or home folder.
import { UNKNOWN_FOLDER, criticalTarget } from './paths'
import { SUBSTITUTION, VARIABLE } from './shell-expansions'

const INLINE_FLAG = /^(?:-[a-zA-Z]*[ceE]|--eval|--print|-p|-r|eval)$/u
const anyOf = (patterns: string[], flags: string) => new RegExp(patterns.join('|'), flags)
/** Starting a program, or running code put together while it runs. */
const ACTS = anyOf(
  [
    '\\b(?:subprocess|child_process|popen\\w*|spawn\\w*|posix_spawn\\w*|execSync|execFile\\w*)\\b',
    '(?<!\\.)\\bexec\\b',
    '\\b(?:os\\.exec\\w*|Kernel\\.exec|exec[lv]p?e?|eval|__import__|__builtins__|__dict__|getattr|globals)\\b',
    '\\b(?:shell_exec|passthru|proc_open|dropDatabase)\\b',
    '(?<!platform\\.)\\bsystem\\b\\s*[("\'$@]',
    '\\b(?:os\\.kill|Deno\\.Command|Deno\\.run|Bun\\.spawn)\\b',
    '\\bBun\\.\\$',
    '\\bdrop\\s+(?:database|schema)\\b',
  ],
  'iu',
)
const DELETES = anyOf(
  [
    '\\b(?:rmtree|removedirs|rm_rf|rm_r|remove_tree|remove_entry\\w*|unlink\\w*)',
    '\\b(?:rmSync|rmdir\\w*|os\\.remove|Deno\\.remove)',
    '\\brm(?=\\s*\\()',
  ],
  'gu',
)

/** The target of a delete, when it is written out as one string. */
function writtenTarget(after: string): string | undefined {
  const text = after.trimStart().replace(/^\(/u, '').trimStart()
  const found = /^(['"])([^'"]*)\1/u.exec(text)

  if (!found) return undefined
  const next = text.slice(found[0].length).trimStart().charAt(0)

  return next === '' || '),;'.includes(next) ? found[2] : undefined
}

const deletesWidely = (code: string) =>
  [...code.matchAll(DELETES)].some((found) => {
    const target = writtenTarget(code.slice(found.index + found[0].length))

    return target === undefined || criticalTarget([target], UNKNOWN_FOLDER, 'deletes') !== null
  })

/** Backticks and `%x` run a command in these languages, and only quote text in the others. */
const SHELL_QUOTES = /`|%x[([{]/u

/** Each piece of code given inline, before the script file if there is one. */
function inlineCode(rest: string[]): string[] {
  const code: string[] = []

  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] ?? ''

    if (INLINE_FLAG.test(word)) code.push(rest[++at] ?? '')
    else if (/^--(?:eval|print)=/u.test(word)) code.push(word.slice(word.indexOf('=') + 1))
    else if (/^-[ceE]./u.test(word)) code.push(word.slice(2))
    else if (!word.startsWith('-')) break
  }

  return code
}

export function actsOrHidden(name: string, rest: string[]): boolean {
  return inlineCode(rest).some(
    (code) =>
      code === VARIABLE ||
      code === SUBSTITUTION ||
      ACTS.test(code) ||
      deletesWidely(code) ||
      (/^(?:perl|ruby|php)$/u.test(name) && SHELL_QUOTES.test(code)),
  )
}

/** An awk program that runs a command: `system()`, or a pipe to or from one. */
export function awkActs(word: string): boolean {
  const code = word.replace(/"(?:[^"\\]|\\.)*"/gu, '\u0003')

  return (
    /\bsystem\s*\(|\|\s*getline|\|&/u.test(code) ||
    code.split(/[;{}\n]/u).some((statement) => /\bprintf?\b.*[^|]\|(?!\|)/u.test(statement))
  )
}
