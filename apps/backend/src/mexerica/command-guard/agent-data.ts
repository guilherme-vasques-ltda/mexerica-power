// A computer's Agents keep their data, and the credential the computer connects with, in one
// folder. Naming that credential in a command, taking the whole folder or deleting it asks,
// whoever's Agent it is.
import { absolutePath, braced, mayName } from './paths'
import { program, shortOption } from './words'

export const AGENT_DATA = "reaches this computer's credential or its Agents' folder"

const CREDENTIAL = /device-(?:credential|identity)\.json|mexerica-agent(?:\.service)?\/joined/iu
/** The user the Agents of a cloud computer run as, and the folder it keeps them in. */
const AGENT_USER = 'mexerica-agent'
const AGENT_FOLDER = 'agent'
const CREDENTIAL_FILES = ['device-credential.json', 'device-identity.json']
const DELETES = new Set(['rm', 'rmdir', 'unlink', 'shred', 'mv'])
/** What reads a folder whole: a copy, an archive, a search or an upload. */
const TAKES = new Set(['cp', 'mv', 'tar', 'zip', 'rsync', 'scp', 'install', 'ln', '7z'])
const SEARCHES = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'find', 'fd'])

/** Another program's memory, where the one that connects the computer keeps its credential. */
const MEMORY =
  /\/proc\/[^\s/]+\/(?:environ|mem|fd)\b|\b(?:gdb|strace|ltrace)\b.*\s(?:-p|--pid)[\s=]*\d|\bgcore\b/u
/** A script that deletes a folder whole. */
const SCRIPTED = /\b(?:rmtree|rmSync|rmdirSync|remove_tree|rm_rf|rm_r)\b/u
const FOLDER = /\/home\/mexerica-agent(?:\/agent(?:\/users(?:\/[\w-]+)?)?)?\/?(?![\w/.-])/u

export function namesCredential(raw: string): boolean {
  const plain = raw.replace(/["'\\]/gu, '')

  return CREDENTIAL.test(plain) || MEMORY.test(plain) || (SCRIPTED.test(raw) && FOLDER.test(raw))
}

/** Whether a command runs as the Agents' own user, whose home `~` then is. */
export const runsAsAgents = (cwd: string): boolean => cwd.startsWith(`/home/${AGENT_USER}`)

/** The path in a word that may carry an option or a form field before it: `-Ffile=@path`. */
const pathOf = (word: string) => word.replace(/^.*[=@<>]/u, '')

/** What a path names under the Agents' folder; null outside it. */
function underAgentFolder(word: string, cwd: string, anyHome: boolean): string[] | null {
  const home = absolutePath(pathOf(word), cwd).split('/').slice(1)

  if (home[0] !== 'home') return null
  // A home not known by name is the Agents' own when the command runs in it.
  const user = home[1] === '~' && anyHome ? AGENT_USER : home[1]

  if (!mayName(user ?? '', [AGENT_USER])) return null
  if (home.length === 2) return []

  return mayName(home[2] ?? '', [AGENT_FOLDER]) ? home.slice(2) : null
}

export function reachesAgentData(words: string[], cwd: string, asAgents: boolean): boolean {
  const names = words.map(program)
  const deletes = names.some((name) => DELETES.has(name))
  const whole =
    names.some((name) => TAKES.has(name) || SEARCHES.has(name)) ||
    words.some((word) => word === '--recursive' || shortOption(word, 'r') || shortOption(word, 'R'))

  return words
    .flatMap((word) => braced(word) ?? [word])
    .some((word) => {
      const file = underAgentFolder(word, cwd, true)

      if (file?.length === 2 && mayName(file[1] ?? '', CREDENTIAL_FILES)) return true
      const under = underAgentFolder(word, cwd, asAgents || runsAsAgents(cwd))

      if (!under) return false
      // `agent/users/<person>` and what holds it; a workspace is deeper.
      if (deletes && under.length <= 3) return true

      return whole && under.length <= 1 && pathOf(word) !== ''
    })
}
