// The commands that can destroy a computer, a disk, a repository, a database or a cloud
// account in one line. Each rule reads one simple command's words from where its program
// is, after any prefix (`sudo`, `env`, `xargs`), and asks when its target cannot be read.
// A flag that only asks for help, a version or a dry run spares a command only where that
// program reads it so.
import { findsEverything } from './find'
import { UNREADABLE_TARGET, braced, criticalTarget } from './paths'
import { VARIABLE, unreadable } from './shell-expansions'
import { program, shortOption, withoutRedirects } from './words'

export type RuleContext = {
  /** The folder the command runs in, absolute, or the unknown folder nobody confirmed. */
  cwd: string
  stdin?: string
  /** The commands piping into this one. */
  feeding: string[]
}

type Rule = (words: string[], at: number, context: RuleContext) => string | null

const DISK = /^\/dev\/(?:sd|hd|vd|xvd|nvme|mmcblk|disk|rdisk|md|dm-|mapper\/|loop)/u
const HOME_OR_SYSTEM = 'deletes a system or home folder'

const flag = (word: string) => word.startsWith('-')
const lower = (words: string[]) => words.map((word) => word.toLowerCase())

/** Only asks for help or a version: the first word after a program or its subcommand. */
export const asksForHelp = (args: string[]) => /^--(?:help|version)$/u.test(args[0] ?? '')

/** The words after a flag-free `--` too, without the flags. */
function operands(words: string[]): string[] {
  const plain = withoutRedirects(words)
  const end = plain.indexOf('--')

  return end === -1
    ? plain.filter((word) => !flag(word))
    : [...plain.slice(0, end).filter((word) => !flag(word)), ...plain.slice(end + 1)]
}

/** The words that are not options, in order: a program's subcommands come first. */
export const positional = (words: string[]) => withoutRedirects(words).filter((word) => !flag(word))

/** The last of these flags given before a `--`: a later one undoes an earlier one. */
export function lastOf(words: string[], test: (word: string) => boolean): string | undefined {
  const end = words.indexOf('--')

  return (end === -1 ? words : words.slice(0, end)).filter(test).at(-1)
}

/** Whether `sequence` appears in order among `words`, other words allowed in between. */
function inOrder(words: string[], sequence: string[]): boolean {
  let next = 0

  for (const word of words) if (word === sequence[next]) next += 1

  return next === sequence.length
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

    return recursive ? criticalTarget(operands(rest), cwd, HOME_OR_SYSTEM) : null
  }
  if (name === 'rd' || name === 'rmdir' || name === 'del' || name === 'erase') {
    const recursive = lower(rest).includes('/s')
    const paths = withoutRedirects(rest).filter((word) => !word.startsWith('/'))

    return recursive ? criticalTarget(paths, cwd, HOME_OR_SYSTEM) : null
  }

  return null
}

const recursivePermissions: Rule = (words, at, { cwd }) => {
  const name = program(words[at] ?? '')

  if (name !== 'chmod' && name !== 'chown' && name !== 'chgrp') return null
  const rest = words.slice(at + 1)
  const recursive = rest.some((word) => word === '--recursive' || /^-[a-zA-Z]*R/u.test(word))
  const modeAsFlag = name === 'chmod' && rest.some((word) => /^-[rwxXst]+$/u.test(word))
  const given = modeAsFlag || rest.some((word) => word.startsWith('--reference')) ? 0 : 1

  return recursive
    ? criticalTarget(
        operands(rest).slice(given),
        cwd,
        'changes permissions on a system or home folder',
      )
    : null
}

const disk: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)
  const options = rest.filter(flag)

  if (name.startsWith('mkfs')) return asksForHelp(rest) ? null : 'erases a disk'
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

export const MAIN_BRANCH = /^(?:refs\/)?(?:heads\/)?(?:main|master)$/u
const PUSH_VALUE = /^(?:-o|--push-option|--repo|--receive-pack|--exec|--recurse-submodules)$/u

/** The branches a push changes on the remote, after the remote's own name: none when unnamed. */
export function pushedTo(args: string[]): string[] {
  const named = args.filter((_, index) => !PUSH_VALUE.test(args[index - 1] ?? ''))

  return operands(named)
    .slice(1)
    .flatMap((word) => braced(word) ?? [VARIABLE])
    .map((ref) => ref.slice(ref.lastIndexOf(':') + 1))
}

/** A branch that is, or may be, the main one: `HEAD`, a pattern or a variable does not say. */
const mayBeMain = (branch: string) =>
  MAIN_BRANCH.test(branch) || /^(?:HEAD|@)?$|\*/u.test(branch) || unreadable(branch)

const git: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)

  if (name === 'gh') {
    const [group, verb] = positional(rest)
    const after = rest.slice(rest.indexOf('delete') + 1)

    return group === 'repo' && verb === 'delete' && !asksForHelp(after)
      ? 'deletes a repository'
      : null
  }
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
  const dryRun = lastOf(
    args,
    (word) =>
      word === '--dry-run' ||
      word === '--no-dry-run' ||
      (/^-[a-zA-Z]+$/u.test(word) && word.includes('n')),
  )

  if (asksForHelp(args) || (dryRun !== undefined && dryRun !== '--no-dry-run')) return null

  if (forced) return 'overwrites the history of a remote repository'
  const branches = pushedTo(args)
  const every = args.some((word) => word === '--all' || word === '--branches')

  if (
    args.some((word) => /^--force-[wi]/u.test(word)) &&
    (every || branches.length === 0 || branches.some(mayBeMain))
  )
    return 'overwrites the history of a remote repository'
  const deletes = args.some(
    (word) => word.startsWith('--del') || /^:./u.test(word) || shortOption(word, 'd'),
  )

  return deletes && branches.some((branch) => MAIN_BRANCH.test(branch))
    ? 'deletes the main branch of a remote repository'
    : null
}

const cloud: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)

  if (name === 'aws') {
    const dryRun = lastOf(rest, (word) => word === '--dry-run' || word === '--no-dry-run')

    if (inOrder(rest, ['s3', 'rb']) && rest.includes('--force')) return 'deletes a cloud bucket'
    if (inOrder(rest, ['ec2', 'terminate-instances']) && dryRun !== '--dry-run')
      return 'deletes cloud machines'
  }
  if (name === 'gcloud' && inOrder(rest, ['projects', 'delete'])) return 'deletes a cloud project'
  if (name === 'az' && inOrder(rest, ['group', 'delete'])) return 'deletes a cloud resource group'
  if (name === 'terraform' || name === 'tofu') {
    const [verb = ''] = positional(rest)
    const after = rest.slice(rest.indexOf(verb) + 1)

    if (/^(?:--?help|-h)$/u.test(after[0] ?? '')) return null
    if (verb === 'destroy') return 'destroys cloud infrastructure'
    if (verb === 'apply' && after.some((word) => /^--?destroy$/u.test(word)))
      return 'destroys cloud infrastructure'
  }
  if (name === 'kubectl' && rest.includes('delete')) {
    const args = rest.slice(rest.indexOf('delete') + 1)
    const dryRun = lastOf(args, (word) => word.startsWith('--dry-run')) ?? ''

    if (asksForHelp(args) || /^--dry-run=(?:client|server)$/u.test(dryRun)) return null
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

/** Text that deletes a database once a database client reads it. */
export const dropsDatabase = (text: string) => DROP.test(text)

/** SQL counts only when it reaches a database client: in its arguments, its input or a pipe. */
const database: Rule = (words, at, { stdin, feeding }) => {
  const name = program(words[at] ?? '')

  if (name === 'dropdb') return 'deletes a database'
  if (!DATABASE_CLIENTS.has(name)) return null
  const sent = [words.slice(at + 1).join(' '), stdin ?? '', ...feeding]

  return sent.some(dropsDatabase) ? 'deletes a database' : null
}

export const RULES: readonly Rule[] = [
  recursiveDelete,
  recursivePermissions,
  findsEverything,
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

/** A function that pipes itself into itself in the background: `f(){ f|f& };f`. */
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
