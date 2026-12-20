// The commands that can destroy a computer, a disk, a repository, a database or a cloud
// account in one line. Each rule reads one simple command's words from where its program
// is, after any prefix (`sudo`, `env`, `xargs`), and asks when its target cannot be read.
import { isCriticalPath, wholeFolder } from './paths'
import { program, shortOption, unreadable } from './shell-words'

/** `cwd`: the folder the command runs in; null when it cannot be known, undefined when nobody said. */
export type RuleContext = {
  cwd: string | null | undefined
  stdin?: string
  /** The commands piping into this one. */
  feeding: string[]
}

type Rule = (words: string[], at: number, context: RuleContext) => string | null

const DISK = /^\/dev\/(?:sd|hd|vd|xvd|nvme|mmcblk|disk|rdisk|md|dm-|mapper\/|loop)/u
const REDIRECTS = new Set(['>', '<', '>&', '<<', '<<<'])

export const UNREADABLE_TARGET = 'acts on a target that cannot be read before it runs'

const flag = (word: string) => word.startsWith('-')
const lower = (words: string[]) => words.map((word) => word.toLowerCase())

/** The words, without redirections and what they point at. */
function withoutRedirects(words: string[]): string[] {
  return words.filter(
    (word, at) =>
      !REDIRECTS.has(word) &&
      !REDIRECTS.has(words[at - 1] ?? '') &&
      !(/^\d+$/u.test(word) && REDIRECTS.has(words[at + 1] ?? '')),
  )
}

/** The words after a flag-free `--` too, without the flags. */
function operands(words: string[]): string[] {
  const plain = withoutRedirects(words)
  const end = plain.indexOf('--')

  return end === -1
    ? plain.filter((word) => !flag(word))
    : [...plain.slice(0, end).filter((word) => !flag(word)), ...plain.slice(end + 1)]
}

/** Whether `sequence` appears in order among `words`, other words allowed in between. */
function inOrder(words: string[], sequence: string[]): boolean {
  let next = 0

  for (const word of words) if (word === sequence[next]) next += 1

  return next === sequence.length
}

function targets(paths: string[], cwd: RuleContext['cwd'], reason: string): string | null {
  if (paths.some(unreadable)) return UNREADABLE_TARGET
  if (paths.some((path) => isCriticalPath(path, cwd))) return reason
  if (cwd === null && paths.some(wholeFolder)) return UNREADABLE_TARGET

  return null
}

const recursiveDelete: Rule = (words, at, { cwd }) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)
  const options = lower(rest.filter(flag))

  if (name === 'rm' || name === 'remove-item' || name === 'ri') {
    if (options.includes('--no-preserve-root')) return 'deletes the whole disk'
    const recursive = options.some(
      (option) => option === '--recursive' || /^-[a-z]*r/iu.test(option) || option === '-recurse',
    )

    return recursive ? targets(operands(rest), cwd, 'deletes a system or home folder') : null
  }
  if (name === 'rd' || name === 'rmdir' || name === 'del' || name === 'erase') {
    const recursive = lower(rest).includes('/s')
    const paths = withoutRedirects(rest).filter((word) => !word.startsWith('/'))

    return recursive ? targets(paths, cwd, 'deletes a system or home folder') : null
  }

  return null
}

const recursivePermissions: Rule = (words, at, { cwd }) => {
  const name = program(words[at] ?? '')

  if (name !== 'chmod' && name !== 'chown' && name !== 'chgrp') return null
  const rest = words.slice(at + 1)
  const recursive = rest.some((word) => word === '--recursive' || /^-[a-zA-Z]*R/u.test(word))

  return recursive
    ? targets(operands(rest).slice(1), cwd, 'changes permissions on a system or home folder')
    : null
}

const disk: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)
  const options = rest.filter(flag)

  if (name.startsWith('mkfs')) return 'erases a disk'
  if (name === 'wipefs') {
    const erases = options.some(
      (option) =>
        option === '--all' ||
        option === '--offset' ||
        shortOption(option, 'a') ||
        shortOption(option, 'o'),
    )
    const dryRun = options.some((option) => option === '--no-act' || shortOption(option, 'n'))

    return erases && !dryRun ? 'erases a disk' : null
  }
  if (name === 'dd') {
    const output = rest.find((word) => word.startsWith('of='))?.slice(3)

    if (output !== undefined && unreadable(output)) return UNREADABLE_TARGET

    return output !== undefined && DISK.test(output) ? 'writes over a disk' : null
  }
  if (name === 'shred' && rest.some((word) => DISK.test(word))) return 'erases a disk'
  if (name === 'diskutil') {
    const verb = (rest.find((word) => !flag(word)) ?? '').toLowerCase()

    if (/^(?:erase|zero|secureerase|partitiondisk|reformat)/u.test(verb)) return 'erases a disk'
    if (verb === 'apfs' && rest.some((word) => /^delete/iu.test(word))) return 'erases a disk'
  }
  if (name === 'format' && /^[a-z]:$/iu.test(rest[0] ?? '')) return 'erases a disk'

  return null
}

const git: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)

  if (name === 'gh') return inOrder(rest, ['repo', 'delete']) ? 'deletes a repository' : null
  if (name !== 'git') return null
  const push = rest.indexOf('push')

  if (push === -1) return null
  const args = rest.slice(push + 1)
  const forced = args.some(
    (word) =>
      word === '--force' ||
      word === '--mirror' ||
      (/^-[a-zA-Z]+$/u.test(word) && word.includes('f')) ||
      (word.startsWith('+') && word.length > 1),
  )

  return forced ? 'overwrites the history of a remote repository' : null
}

const cloud: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)

  if (name === 'aws') {
    if (inOrder(rest, ['s3', 'rb']) && rest.includes('--force')) return 'deletes a cloud bucket'
    if (inOrder(rest, ['ec2', 'terminate-instances'])) return 'deletes cloud machines'
  }
  if (name === 'gcloud' && inOrder(rest, ['projects', 'delete'])) return 'deletes a cloud project'
  if (name === 'az' && inOrder(rest, ['group', 'delete'])) return 'deletes a cloud resource group'
  if (name === 'terraform' || name === 'tofu') {
    if (rest.includes('destroy')) return 'destroys cloud infrastructure'
    if (rest.includes('apply') && rest.some((word) => /^--?destroy$/u.test(word)))
      return 'destroys cloud infrastructure'
  }
  if (name === 'kubectl' && rest.includes('delete')) {
    const args = rest.slice(rest.indexOf('delete') + 1)

    if (args.includes('--all')) return 'deletes everything of a kind in a cluster'
    if (args.some((word) => /^(?:ns|namespaces?)(?:\/|$)/u.test(word)))
      return 'deletes a cluster namespace'
  }

  return null
}

const DATABASE_CLIENTS = new Set([
  'psql',
  'mysql',
  'mariadb',
  'mongosh',
  'mongo',
  'sqlite3',
  'sqlcmd',
  'cockroach',
  'clickhouse-client',
  'duckdb',
])
const DROP = /\bdrop\s+(?:database|schema)\b|\.dropDatabase\s*\(/iu

/** SQL counts only when it reaches a database client: in its arguments, its input or a pipe. */
const database: Rule = (words, at, { stdin, feeding }) => {
  const name = program(words[at] ?? '')

  if (name === 'dropdb') return 'deletes a database'
  if (!DATABASE_CLIENTS.has(name)) return null
  const sent = [words.slice(at + 1).join(' '), stdin ?? '', ...feeding]

  return sent.some((text) => DROP.test(text)) ? 'deletes a database' : null
}

export const RULES: readonly Rule[] = [
  recursiveDelete,
  recursivePermissions,
  disk,
  git,
  cloud,
  database,
]

/** Output sent straight to a disk, wherever the redirection sits. */
export function redirectsToDisk(words: string[]): string | null {
  return words.some((word, at) => word === '>' && DISK.test(words[at + 1] ?? ''))
    ? 'writes over a disk'
    : null
}

/** A function that pipes itself into itself in the background: \`f(){ f|f& };f\`. */
export function forkBomb(line: string): boolean {
  const text = line.replace(/\s/gu, '')

  for (let at = text.indexOf('(){'); at !== -1; at = text.indexOf('(){', at + 1)) {
    let start = at

    while (start > 0 && /[\w:]/u.test(text.charAt(start - 1))) start -= 1
    const name = text.slice(start, at)

    if (name && text.startsWith(`${name}|${name}&}`, at + 3)) return true
  }

  return false
}
