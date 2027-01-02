import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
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
const MAX_PATCH_OUTPUT = 8 * 1024 * 1024
const LINK_OR_SUBMODULE = new Set(['120000', '160000'])
const DIFF = ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-color', '--find-renames']

/** Runs on the snapshot; `index` names another, empty at first, in the same temporary folder. */
export type Git = {
  (
    args: string[],
    options?: { input?: string | Buffer; index?: string; maxBuffer?: number },
  ): Promise<Buffer>
  /** What Git prints, as it comes: for an answer of any length. */
  text: (args: string[], input: string) => AsyncIterable<string>
}

export type Change = {
  path: string
  /** Where a renamed file was. */
  origin?: string
  deleted: boolean
  newOid: string
  /** A symbolic link or a nested repository, on either side. */
  special: boolean
}

/**
 * Runs `read` on the copy as it is on disk, staged or not, through an index of its own: without it
 * Git sees a file renamed by hand as one deleted and one new. `staged` lists the person's index as
 * it was. Their index and objects are never written.
 */
export async function withSnapshot<T>(
  root: string,
  read: (git: Git, staged: Buffer) => Promise<T>,
) {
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
      GIT_OBJECT_DIRECTORY: path.join(folder, 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objects.includes(path.delimiter)
        ? JSON.stringify(objects)
        : objects,
    }
    // A split index would leave a new shared file in the person's repository.
    const full = async (args: string[]) => [
      '-c',
      'core.splitIndex=false',
      ...(await gitArgs(root, args)),
    ]
    const options = (name: string) => ({
      env: { ...env, GIT_INDEX_FILE: path.join(folder, name) },
      windowsHide: true,
      timeout: 60_000,
    })
    const run = async (
      args: string[],
      { input, index: name = 'index', maxBuffer }: Parameters<Git>[1] = {},
    ) => {
      const command = execute('git', await full(args), {
        ...options(name),
        encoding: 'buffer',
        maxBuffer: maxBuffer ?? 64 * 1024 * 1024,
      })

      command.child.stdin?.on('error', () => {})
      command.child.stdin?.end(input)

      return (await command).stdout
    }

    async function* text(args: string[], input: string) {
      // Match the other Git calls: PATH comes from Electron.
      // eslint-disable-next-line sonarjs/no-os-command-from-path
      const child = spawn('git', await full(args), {
        ...options('index'),
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      const closed = once(child, 'close').then(
        ([code]) => code === 0,
        () => false,
      )

      try {
        child.stdin.on('error', () => {})
        child.stdin.end(input)
        yield* child.stdout.setEncoding('utf8') as AsyncIterable<string>
        if (!(await closed)) throw new Error('Could not read Git objects')
      } finally {
        child.kill()
      }
    }
    const git: Git = Object.assign(run, { text })
    const staged = await git(['ls-files', '-s', '-z'])

    await git(['add', '-A'])

    return await read(git, staged)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Every change since the base, renames included. Where content was copied from is traced apart. */
export async function listChanges(git: Git, base: string) {
  const output = await git([...DIFF, '-l0', '--raw', '--no-abbrev', '-z', base, '--'])
  const tokens = output.toString().split('\0')
  const changes: Change[] = []
  let index = 0

  while (index < tokens.length) {
    const header = tokens[index++]

    if (!header) continue
    const [oldMode = '', newMode = '', , newOid = '', status = ''] = header.slice(1).split(' ')
    const origin = status.startsWith('R') ? tokens[index++] : undefined
    const file = tokens[index++]

    if (!header.startsWith(':') || !file) throw new Error('Unreadable Git changes')
    changes.push({
      path: file,
      origin,
      deleted: status === 'D',
      newOid,
      special: LINK_OR_SUBMODULE.has(oldMode.slice(1)) || LINK_OR_SUBMODULE.has(newMode),
    })
  }

  return changes
}

function batches(changes: Change[]) {
  const all: string[][] = []
  let size = MAX_PATHSPEC_CHARS

  for (const change of changes) {
    const names = change.origin ? [change.origin, change.path] : [change.path]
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
    const diff = async (flags: string[], maxBuffer?: number) =>
      (await git([...DIFF, ...flags, base, '--', ...specs], { maxBuffer })).toString()
    const [names, numstat, patches] = await Promise.all([
      diff(['--name-status', '-z']),
      diff(['--numstat', '-z']),
      diff(['-U3', '--src-prefix=a/', '--dst-prefix=b/'], MAX_PATCH_OUTPUT).catch(overLimit),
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
  const origins = new Set(changes.map((change) => change.origin))

  return files.filter(
    (file) => wanted.has(file.path) && (!file.previousPath || origins.has(file.previousPath)),
  )
}
