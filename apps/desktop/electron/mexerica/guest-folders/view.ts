import path from 'node:path'

import { isSecretPath } from '../../../../../packages/redaction/src/secret-path.ts'
import { digest } from '../../project-memory/sources-git.ts'
import { taskChanges } from '../../project-workspaces/task-changes.ts'

import { ignoredPaths } from './ignored.ts'

import type { GuestPreview } from '../../../shared/mexerica/guest-folders.ts'
import type { ChangedFileView } from '../../../shared/mexerica/task-changes.ts'

/** Under the server's 1 MiB limit for a published version. */
export const MAX_BODY_BYTES = 900 * 1024

type Copy = Parameters<typeof taskChanges>[0] & { relativeProjectPath: string }

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value))
const pathsOf = (file: ChangedFileView) =>
  file.previousPath ? [file.previousPath, file.path] : [file.path]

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

/**
 * The changes of an isolated copy as a guest may read them: only the project's folder, nothing Git
 * ignores and no file with a secret name, under its old name or its new one. A Git failure throws.
 */
export async function guestView(record: Copy): Promise<GuestPreview> {
  const changes = await taskChanges(record, { ignoreWhitespace: false })

  if (changes.state !== 'ready') return changes
  const folder = record.relativeProjectPath.split(path.sep).join('/')
  const prefix = folder && folder !== '.' ? `${folder}/` : ''
  const inside = changes.files.filter((file) =>
    pathsOf(file).every((name) => name.startsWith(prefix)),
  )
  const ignored = await ignoredPaths(record.worktreeRoot, inside.flatMap(pathsOf))
  const safe = inside.filter(
    (file) => !pathsOf(file).some((name) => ignored.has(name) || isSecretPath(name)),
  )
  const files = fit(
    safe.map(({ previousPath, ...file }) => ({
      ...file,
      path: file.path.slice(prefix.length),
      ...(previousPath ? { previousPath: previousPath.slice(prefix.length) } : {}),
    })),
  )

  return {
    state: 'ready',
    files,
    hidden: inside.length - safe.length,
    omittedFiles: changes.omittedFiles,
    digest: digest(JSON.stringify(files)),
  }
}
