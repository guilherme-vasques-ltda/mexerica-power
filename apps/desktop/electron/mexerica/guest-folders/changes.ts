import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import { sanitizedGitEnv } from '../../project-memory/sources-git.ts'
import { gitArgs, inspectGit } from '../../project-workspaces/git.ts'
import { trackedEntries } from '../../project-workspaces/task-changes-files.ts'
import {
  parseNameStatus,
  parseNumstat,
  parsePatches,
} from '../../project-workspaces/task-changes-parse.ts'

import type { ChangedFileView } from '../../../shared/mexerica/task-changes.ts'

const execute = promisify(execFile)
// Keeps each command line under the Windows limit.
const MAX_PATHSPEC_CHARS = 20_000
const LINK_OR_SUBMODULE = new Set(['120000', '160000'])
const DIFF = ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-color', '--find-renames']

export type Git = (args: string[], input?: string) => Promise<string>

export type Change = {
  path: string
  /** Where the content came from, when Git finds it was renamed or copied. */
  origin?: string
  renamed: boolean
  deleted: boolean
  /** An existing file with other content than at the base. */
  edited: boolean
  oldOid: string
  newMode: string
  newOid: string
  /** A symbolic link or a nested repository, on either side. */
  special: boolean
}

/**
 * Runs `read` on the copy as it is on disk, staged or not, through an index of its own: without it
 * Git sees a file renamed by hand as one deleted and one new. The person's index and objects are
 * never written.
 */
export async function withSnapshot<T>(root: string, read: (git: Git) => Promise<T>) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'mexerica-guest-'))

  try {
    const location = async (name: string) =>
      (await inspectGit(root, 'rev-parse', '--path-format=absolute', '--git-path', name)).trimEnd()
    const index = path.join(folder, 'index')
    const objects = await location('objects')

    // The timestamps tell Git which files to read again.
    await cp(await location('index'), index, { preserveTimestamps: true })
    await mkdir(path.join(folder, 'objects'))
    const env = {
      ...sanitizedGitEnv(),
      GIT_INDEX_FILE: index,
      GIT_OBJECT_DIRECTORY: path.join(folder, 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objects.includes(path.delimiter)
        ? JSON.stringify(objects)
        : objects,
    }
    const git: Git = async (args, input) => {
      // A split index would leave a new shared file in the person's repository.
      const full = ['-c', 'core.splitIndex=false', ...(await gitArgs(root, args))]
      const command = execute('git', full, {
        env,
        windowsHide: true,
        timeout: 60_000,
        maxBuffer: (input === undefined ? 8 : 64) * 1024 * 1024,
      })

      command.child.stdin?.on('error', () => {})
      command.child.stdin?.end(input)

      return (await command).stdout
    }

    await git(['add', '-A'])

    return await read(git)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

async function rawChanges(git: Git, base: string) {
  const output = await git([
    ...DIFF,
    '--find-copies',
    '--find-copies-harder',
    // Empty files have nothing to trace, and any of them would pass for a copy of another.
    '--no-rename-empty',
    // No limit: over it, Git skips the detection without failing.
    '-l0',
    '--raw',
    '--no-abbrev',
    '-z',
    base,
    '--',
  ])
  const tokens = output.split('\0')
  const changes: Change[] = []
  let index = 0

  while (index < tokens.length) {
    const header = tokens[index++]

    if (!header) continue
    const [oldMode = '', newMode = '', oldOid = '', newOid = '', status = ''] = header
      .slice(1)
      .split(' ')
    const renamed = status.startsWith('R')
    const origin = renamed || status.startsWith('C') ? tokens[index++] : undefined
    const file = tokens[index++]

    if (!header.startsWith(':') || !file) throw new Error('Unreadable Git changes')
    changes.push({
      path: file,
      origin,
      renamed,
      deleted: status === 'D',
      edited: status === 'M' && oldOid !== newOid,
      oldOid,
      newMode,
      newOid,
      special: LINK_OR_SUBMODULE.has(oldMode.slice(1)) || LINK_OR_SUBMODULE.has(newMode),
    })
  }

  return changes
}

/**
 * Every change since the base, each with the file its content came from, if not itself. Git traces
 * new files only, so an edited one is also shown to it as new, under a name of its own: content
 * copied over an existing file is then traced like any other.
 */
export async function listChanges(git: Git, base: string, folder: string) {
  const changes = await rawChanges(git, base)
  // Only what is inside the project's folder can leave.
  const edited = changes.filter(
    (change) => change.edited && !change.special && change.path.startsWith(folder),
  )

  if (edited.length === 0) return changes
  const twin = `.mexerica-origin-${randomUUID()}/`

  await git(
    ['update-index', '-z', '--index-info'],
    edited.map((file) => `${file.newMode} ${file.newOid}\t${twin}${file.path}\0`).join(''),
  )
  const traced = new Map(
    (await rawChanges(git, base)).flatMap((change) =>
      change.path.startsWith(twin) ? [[change.path.slice(twin.length), change]] : [],
    ),
  )

  return changes.map((change) => {
    const from = traced.get(change.path)

    // The same content the file had, here or in a twin elsewhere, is its own.
    return from?.origin && from.oldOid !== change.oldOid
      ? { ...change, origin: from.origin }
      : change
  })
}

function batches(changes: Change[]) {
  const all: string[][] = []
  let size = MAX_PATHSPEC_CHARS

  for (const change of changes) {
    const names = change.renamed && change.origin ? [change.origin, change.path] : [change.path]
    const specs = names.map((name) => `:(literal)${name}`)
    const length = specs.join(' ').length

    if (size + length >= MAX_PATHSPEC_CHARS) {
      all.push([])
      size = 0
    }
    all.at(-1)!.push(...specs)
    size += length
  }

  return all
}

// Only the size limit is an answer. Any other failure stops the whole publication.
const overLimit = (error: unknown) => {
  if ((error as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return null
  throw error
}

/** The content of these changes only: no other file is named to Git. */
export async function readChanges(git: Git, base: string, changes: Change[]) {
  const files: ChangedFileView[] = []

  for (const specs of batches(changes)) {
    const diff = (...flags: string[]) => git([...DIFF, ...flags, base, '--', ...specs])
    const [names, numstat, patches] = await Promise.all([
      diff('--name-status', '-z'),
      diff('--numstat', '-z'),
      diff('-U3', '--src-prefix=a/', '--dst-prefix=b/').catch(overLimit),
    ])

    files.push(
      ...trackedEntries(
        parseNameStatus(names),
        parseNumstat(numstat),
        parsePatches(patches ?? ''),
        patches === null,
      ),
    )
  }
  // A path that became a folder would also name what is inside it.
  const wanted = new Set(changes.map((change) => change.path))
  const origins = new Set(changes.flatMap((change) => (change.renamed ? [change.origin] : [])))

  return files.filter(
    (file) => wanted.has(file.path) && (!file.previousPath || origins.has(file.previousPath)),
  )
}
