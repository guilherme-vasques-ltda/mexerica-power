// Where a command leaves the shell, for the ones after it.
import { programs } from './launchers'
import { UNKNOWN_FOLDER, absolutePath, folderOf } from './paths'
import { program } from './words'

const MOVES = new Set(['cd', 'pushd', 'chdir', 'set-location', 'sl'])

/** The folder a command leaves the shell in, when it ran in `cwd`. */
export function movedTo(words: string[], cwd: string): string {
  for (const start of programs(words, cwd)) {
    const name = program(start.words[start.at] ?? '')

    if (name === 'popd') return UNKNOWN_FOLDER
    if (!MOVES.has(name)) continue
    const rest = start.words.slice(start.at + 1)
    const target = rest.find((word) => word === '-' || !word.startsWith('-'))

    if (target === undefined) return absolutePath('~')

    return target === '-' ? UNKNOWN_FOLDER : folderOf(target, start.cwd)
  }

  return cwd
}
