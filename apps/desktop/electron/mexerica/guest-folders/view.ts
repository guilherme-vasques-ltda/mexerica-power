import { lstat } from 'node:fs/promises'
import path from 'node:path'

import { isSecretPath } from '../../../../../packages/redaction/src/secret-path.ts'
import { digest } from '../../project-memory/sources-git.ts'
import { inspectGit, verifyGitConfig } from '../../project-workspaces/git.ts'
import { MAX_FILES, limitTotalPatches } from '../../project-workspaces/task-changes-files.ts'
import { resolveBase } from '../../project-workspaces/task-changes.ts'
import { gitOperation } from '../../project-workspaces/worktree-status.ts'

import { listChanges, readChanges, withSnapshot } from './changes.ts'
import { ignoredPaths } from './ignored.ts'
import { privateLines, repeats } from './private-lines.ts'

import type { GuestPreview } from '../../../shared/mexerica/guest-folders.ts'
import type { ChangedFileView } from '../../../shared/mexerica/task-changes.ts'
import type { Change, Git } from './changes.ts'

/** Under the server's 1 MiB limit for a published version. */
export const MAX_BODY_BYTES = 900 * 1024

type Copy = {
  state: string
  worktreeRoot: string
  sourceRoot: string
  relativeProjectPath: string
  baseBranch: string
  baseCommit: string
}

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value))

/** Drops the largest patches first, so as many files as possible stay readable. */
function fit(files: ChangedFileView[]) {
  let size = bytes({ files })

  for (const file of [...files].sort((a, b) => (b.patch?.length ?? 0) - (a.patch?.length ?? 0))) {
    if (size <= MAX_BODY_BYTES || !file.patch) break
    const before = bytes(file)

    delete file.patch
    file.omitted = 'tooLarge'
    size -= before - bytes(file)
  }

  return files
}

/** The files of the base commit. */
async function baseFiles(git: Git, base: string) {
  const output = await git(['ls-tree', '-r', '-z', '--full-tree', base])

  return output.split('\0').flatMap((entry) => {
    const [header = '', file] = entry.split('\t')
    const [, type, oid] = header.split(' ')

    return file && oid && type === 'blob' ? [{ path: file, oid }] : []
  })
}

/** Which of these files sit under a folder of the copy that has a `.git` of its own. */
async function inNestedRepository(root: string, names: string[]) {
  const folders = new Map<string, Promise<boolean>>()
  const marked = (folder: string) => {
    let known = folders.get(folder)

    known ??= lstat(path.join(root, folder, '.git')).then(
      () => true,
      (error: unknown) => {
        const { code } = error as { code?: unknown }

        if (code === 'ENOENT' || code === 'ENOTDIR') return false
        throw error
      },
    )
    folders.set(folder, known)

    return known
  }
  const nested = new Set<string>()

  for (const name of names) {
    const parts = name.split('/')

    for (let depth = 1; depth < parts.length; depth++)
      if (await marked(parts.slice(0, depth).join('/'))) nested.add(name)
  }

  return nested
}

/** What of these changes a guest may read, and how many files were held back. */
async function filter(git: Git, base: string, record: Copy) {
  const root = record.worktreeRoot
  const source = (await inspectGit(record.sourceRoot, 'rev-parse', '--show-toplevel')).trimEnd()
  const folder = record.relativeProjectPath.split(path.sep).join('/')
  const prefix = folder && folder !== '.' ? `${folder}/` : ''
  const [changes, tree] = await Promise.all([listChanges(git, base, prefix), baseFiles(git, base)])
  const changed = changes.flatMap((change) =>
    change.origin ? [change.origin, change.path] : [change.path],
  )
  const names = [...tree.map((file) => file.path), ...changed]
  const ignored = await ignoredPaths([root, source], [...new Set(names)])
  const nested = await inNestedRepository(root, changed)
  const isPrivate = (name: string) => ignored.has(name) || isSecretPath(name)
  const mayLeave = (name: string) =>
    name.startsWith(prefix) && !isPrivate(name) && !nested.has(name)
  const inside = changes.filter((change) => change.path.startsWith(prefix))
  const allowed = inside.filter(
    (change) =>
      !change.special && mayLeave(change.path) && (!change.origin || mayLeave(change.origin)),
  )
  const removed = new Set(
    changes.flatMap((change: Change) => {
      if (change.deleted) return [change.path]

      return change.renamed && change.origin ? [change.origin] : []
    }),
  )
  const objects = [
    ...tree
      .filter(
        (file) => isPrivate(file.path) || (!file.path.startsWith(prefix) && removed.has(file.path)),
      )
      .map((file) => file.oid),
    ...changes
      .filter((change) => !change.deleted && !change.special && isPrivate(change.path))
      .map((change) => change.newOid),
  ]
  const lines = await privateLines(git, objects, [root, source])
  const read = await readChanges(git, base, allowed.slice(0, MAX_FILES))

  // The old content of a deleted file is not a change anyone needs to read.
  for (const file of read) if (file.status === 'deleted') delete file.patch
  const safe = read.filter((file) => !file.patch || !repeats(file.patch, lines))

  return {
    prefix,
    safe,
    hidden: inside.length - allowed.length + read.length - safe.length,
    omittedFiles: Math.max(0, allowed.length - MAX_FILES),
  }
}

/**
 * The changes of an isolated copy as a guest may read them: only the project's folder, nothing Git
 * ignores and nothing with a secret name, under its old name or its new one, nor any file that
 * repeats a line of one of those. When in doubt a file stays. A Git failure throws.
 */
export async function guestView(record: Copy): Promise<GuestPreview> {
  if (record.state !== 'ready') return { state: 'unavailable', reason: 'missing' }
  const root = record.worktreeRoot

  if (await gitOperation(root)) return { state: 'unavailable', reason: 'busy' }
  await verifyGitConfig(root)
  const base = await resolveBase(root, record)

  if (!base) return { state: 'unavailable', reason: 'no-base' }
  const { prefix, safe, hidden, omittedFiles } = await withSnapshot(root, (git) =>
    filter(git, base, record),
  )
  const relative = safe.map(({ previousPath, ...file }): ChangedFileView => ({
    ...file,
    path: file.path.slice(prefix.length),
    ...(previousPath ? { previousPath: previousPath.slice(prefix.length) } : {}),
  }))

  limitTotalPatches(relative)
  const files = fit(relative)

  return { state: 'ready', files, hidden, omittedFiles, digest: digest(JSON.stringify(files)) }
}
