// The commands that can destroy a computer, a disk, a repository, a database or a cloud
// account in one line. Each rule reads one simple command's words, from any word on, so a
// prefix (`sudo`, `env`, `xargs`, `bash -c`) does not hide the program.
import { isCriticalPath } from './paths'
import { program } from './shell-words'

type Rule = (words: string[], at: number) => string | null

const DISK = /^\/dev\/(?:sd|hd|vd|xvd|nvme|mmcblk|disk|rdisk|md|dm-|mapper\/|loop)/u

const flag = (word: string) => word.startsWith('-')
const lower = (words: string[]) => words.map((word) => word.toLowerCase())

/** The words after a flag-free `--` too, without the flags. */
function operands(words: string[]): string[] {
  const end = words.indexOf('--')

  return end === -1
    ? words.filter((word) => !flag(word))
    : [...words.slice(0, end).filter((word) => !flag(word)), ...words.slice(end + 1)]
}

/** Whether `sequence` appears in order among `words`, other words allowed in between. */
function inOrder(words: string[], sequence: string[]): boolean {
  let next = 0

  for (const word of words) if (word === sequence[next]) next += 1

  return next === sequence.length
}

const recursiveDelete: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)
  const options = lower(rest.filter(flag))

  if (name === 'rm' || name === 'remove-item' || name === 'ri') {
    if (options.includes('--no-preserve-root')) return 'deletes the whole disk'
    const recursive = options.some(
      (option) => option === '--recursive' || /^-[a-z]*r/iu.test(option) || option === '-recurse',
    )

    return recursive && operands(rest).some(isCriticalPath)
      ? 'deletes a system or home folder'
      : null
  }
  if (name === 'rd' || name === 'rmdir' || name === 'del' || name === 'erase') {
    const recursive = lower(rest).includes('/s')

    return recursive && rest.some((word) => !word.startsWith('/') && isCriticalPath(word))
      ? 'deletes a system or home folder'
      : null
  }

  return null
}

const recursivePermissions: Rule = (words, at) => {
  const name = program(words[at] ?? '')

  if (name !== 'chmod' && name !== 'chown' && name !== 'chgrp') return null
  const rest = words.slice(at + 1)
  const recursive = rest.some((word) => word === '--recursive' || /^-[a-zA-Z]*R/u.test(word))

  return recursive && operands(rest).some(isCriticalPath)
    ? 'changes permissions on a system or home folder'
    : null
}

const disk: Rule = (words, at) => {
  const name = program(words[at] ?? '')
  const rest = words.slice(at + 1)

  if (name.startsWith('mkfs') || name === 'wipefs') return 'erases a disk'
  if (name === 'dd' && rest.some((word) => word.startsWith('of=') && DISK.test(word.slice(3))))
    return 'writes over a disk'
  if (name === '>' && DISK.test(rest[0] ?? '')) return 'writes over a disk'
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

const database: Rule = (words, at) =>
  program(words[at] ?? '') === 'dropdb' ? 'deletes a database' : null

export const RULES: readonly Rule[] = [
  recursiveDelete,
  recursivePermissions,
  disk,
  git,
  cloud,
  database,
]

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

/** A function that pipes itself into itself in the background: \`f(){ f|f& };f\`. */
function forkBomb(line: string): boolean {
  const text = line.replace(/\s/gu, '')

  for (let at = text.indexOf('(){'); at !== -1; at = text.indexOf('(){', at + 1)) {
    let start = at

    while (start > 0 && /[\w:]/u.test(text.charAt(start - 1))) start -= 1
    const name = text.slice(start, at)

    if (name && text.startsWith(`${name}|${name}&}`, at + 3)) return true
  }

  return false
}

/** Rules that read the whole line: SQL counts only when the line hands it to a database client. */
export function lineRule(line: string): string | null {
  if (forkBomb(line)) return 'starts processes until the computer stops'
  const words = line.split(/[\s;&|()`'"]+/u)

  if (DROP.test(line) && words.some((word) => DATABASE_CLIENTS.has(program(word))))
    return 'deletes a database'

  return null
}
