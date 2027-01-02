import path from 'node:path'

import { isSecretPath } from '../../../../../packages/redaction/src/secret-path.ts'
import { digest } from '../../project-memory/sources-git.ts'
import { inspectGit, verifyGitConfig } from '../../project-workspaces/git.ts'
import { MAX_FILES, limitTotalPatches } from '../../project-workspaces/task-changes-files.ts'
import { resolveBase } from '../../project-workspaces/task-changes.ts'
import { gitOperation } from '../../project-workspaces/worktree-status.ts'

import { listChanges, readChanges, withSnapshot } from './changes.ts'
import { ignoredPaths } from './ignored.ts'
import { linesOf, removes, takenFrom } from './origins.ts'
import {
  historyVersions,
  ignoredVersions,
  inNestedRepository,
  indexVersions,
  treeVersions,
} from './versions.ts'

import type { GuestPreview } from '../../../shared/mexerica/guest-folders.ts'
import type { ChangedFileView } from '../../../shared/mexerica/task-changes.ts'
import type { Git } from './changes.ts'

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

/** What of these changes a guest may read, and how many files were held back. */
async function filter(git: Git, staged: Buffer, base: string, record: Copy) {
  const root = record.worktreeRoot
  const source = (await inspectGit(record.sourceRoot, 'rev-parse', '--show-toplevel')).trimEnd()
  const folder = record.relativeProjectPath.split(path.sep).join('/')
  const prefix = folder && folder !== '.' ? `${folder}/` : ''
  const [changes, atBase, history, onDisk, unsaved] = await Promise.all([
    listChanges(git, base),
    treeVersions(git, base),
    historyVersions(git, base),
    git(['ls-files', '-s', '-z']).then(indexVersions),
    ignoredVersions(git, [root, source]),
  ])
  const versions = [...atBase, ...history, ...indexVersions(staged), ...onDisk]
  const names = [
    ...new Set([
      ...versions.map((version) => version.path),
      ...changes.flatMap((change) =>
        change.origin ? [change.origin, change.path] : [change.path],
      ),
    ]),
  ]
  const ignored = await ignoredPaths([root, source], names)
  const nested = await inNestedRepository(root, names)
  const isPrivate = (name: string) => ignored.has(name) || nested.has(name) || isSecretPath(name)
  const mayLeave = (name: string) => name.startsWith(prefix) && !isPrivate(name)
  const inside = changes.filter((change) => change.path.startsWith(prefix))
  const allowed = inside.filter(
    (change) =>
      !change.special && mayLeave(change.path) && (!change.origin || mayLeave(change.origin)),
  )
  const removed = new Set(
    changes.flatMap((change) => {
      if (change.deleted) return [change.path]

      return change.origin ? [change.origin] : []
    }),
  )
  const own = new Map(atBase.map((version) => [version.path, version.oid]))
  const chosen = allowed.slice(0, MAX_FILES)
  // Everything outside the project or private, in any state Git or the disk knows.
  const secret = [
    ...versions.filter(
      ({ path: name }) => isPrivate(name) || (!name.startsWith(prefix) && removed.has(name)),
    ),
    ...unsaved,
  ]
  const outside = versions.filter((version) => !version.path.startsWith(prefix))
  const sources = new Set([...secret, ...outside].map((version) => version.oid))
  const lines = await linesOf(
    git,
    secret.map((version) => version.oid),
  )
  const taken = await takenFrom(
    git,
    chosen.flatMap((change) =>
      change.deleted
        ? []
        : [
            {
              path: change.path,
              oid: change.newOid,
              own: own.get(change.origin ?? change.path),
            },
          ],
    ),
    sources,
    lines,
  )
  const read = await readChanges(
    git,
    base,
    chosen.filter((change) => !taken.has(change.path)),
  )

  // The old content of a deleted file is not a change anyone needs to read.
  for (const file of read) if (file.status === 'deleted') delete file.patch
  const safe = read.filter((file) => !file.patch || !removes(file.patch, lines))

  return {
    prefix,
    safe,
    hidden: inside.length - allowed.length + taken.size + read.length - safe.length,
    omittedFiles: Math.max(0, allowed.length - MAX_FILES),
  }
}

/**
 * The changes of an isolated copy as a guest may read them: only the project's folder, nothing Git
 * ignores and nothing with a secret name, and no file that took content from any of those, in any
 * state Git or the disk knows. When in doubt a file stays. A Git failure throws.
 */
export async function guestView(record: Copy): Promise<GuestPreview> {
  if (record.state !== 'ready') return { state: 'unavailable', reason: 'missing' }
  const root = record.worktreeRoot

  if (await gitOperation(root)) return { state: 'unavailable', reason: 'busy' }
  await verifyGitConfig(root)
  const base = await resolveBase(root, record)

  if (!base) return { state: 'unavailable', reason: 'no-base' }
  const { prefix, safe, hidden, omittedFiles } = await withSnapshot(root, (git, staged) =>
    filter(git, staged, base, record),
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
