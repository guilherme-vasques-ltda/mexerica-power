// MEP-3035: a bounded manifest of pending files in the project folder authorized for a move.
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'

import { containsCredential } from '../../../../../../packages/redaction/src/redact.ts'
import { isSecretName } from '../../../mexerica/checkpoints/limits.ts'
import { inspectGitLarge } from '../../../project-workspaces/git.ts'
import { isInside } from '../../../project-workspaces/paths.ts'

const MAX_FILES = 300
const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_TOTAL_BYTES = 200 * 1024 * 1024

function safeRelativePath(value: string) {
  return (
    value.length > 0 &&
    value.length <= 4096 &&
    !value.includes('\\') &&
    !value.includes('\0') &&
    value
      .split('/')
      .every(
        (part) =>
          Boolean(part) &&
          part !== '.' &&
          part !== '..' &&
          !part.startsWith('.') &&
          !isSecretName(part) &&
          !/^(?:mexerica-secret-|id_ed25519|id_ecdsa)/i.test(part) &&
          !/^(?:credentials|secrets?)(?:[.]|$)/i.test(part) &&
          !/[.](?:p12|pfx|jks|kdbx)$/i.test(part),
      )
  )
}

export type ProjectChangeEntry = {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  size: number
  sha256?: string
}

export type ProjectChangesManifest = { files: ProjectChangeEntry[]; bytes: number; skipped: number }

function parseProjectNames(output: string) {
  const tokens = output.split('\0')
  const changes: { path: string; status: ProjectChangeEntry['status'] }[] = []

  for (let index = 0; index < tokens.length;) {
    const code = tokens[index++]

    if (!code) continue
    if (code.startsWith('R') || code.startsWith('C')) {
      index++
      const current = tokens[index++]

      if (current)
        changes.push({ path: current, status: code.startsWith('R') ? 'renamed' : 'modified' })
      continue
    }
    const file = tokens[index++]

    if (!file) continue
    changes.push({
      path: file,
      status: code.startsWith('A') ? 'added' : code.startsWith('D') ? 'deleted' : 'modified',
    })
  }

  return changes
}

class ExcludedProjectFile extends Error {}

async function readProjectFile(root: string, relative: string) {
  const absolute = path.resolve(root, ...relative.split('/'))

  if (!isInside(root, absolute) || absolute === root) throw new Error('Invalid project path')
  let parent = root

  for (const part of relative.split('/').slice(0, -1)) {
    parent = path.join(parent, part)
    const stat = await lstat(parent)

    if (!stat.isDirectory() || stat.isSymbolicLink() || (await realpath(parent)) !== parent)
      throw new Error('Unsafe project path')
  }
  const entry = await lstat(absolute)

  if (!entry.isFile() || entry.nlink !== 1 || entry.size > MAX_FILE_BYTES)
    throw new ExcludedProjectFile('Unsupported project file')
  const handle = await open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))

  try {
    const stat = await handle.stat()

    if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_FILE_BYTES)
      throw new Error('Unsupported project file')
    const bytes = await handle.readFile()

    if (bytes.includes('PRIVATE KEY-----') || containsCredential(bytes.toString('latin1')))
      throw new ExcludedProjectFile('Sensitive project file')

    if (bytes.length !== stat.size) throw new Error('Project file changed')

    return { size: bytes.length, bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
  } finally {
    await handle.close()
  }
}

/** Called only after the server resolves the requested project ID to its linked local folder. */
export async function projectChangesManifest(folder: string): Promise<ProjectChangesManifest> {
  const root = await realpath(folder)
  const raw = await inspectGitLarge(root, 'diff', '--name-status', '-z', 'HEAD', '--')
  const untracked = (
    await inspectGitLarge(root, 'ls-files', '--others', '--exclude-standard', '-z')
  )
    .split('\0')
    .filter(Boolean)
    .map((file) => ({ path: file, status: 'added' as const }))
  const changes = [...parseProjectNames(raw), ...untracked]
  const files: ProjectChangeEntry[] = []
  let bytes = 0
  let skipped = 0

  for (const change of changes) {
    if (!safeRelativePath(change.path)) {
      skipped++
      continue
    }
    if (files.length >= MAX_FILES) throw new Error('Project change manifest exceeds file limit')
    if (change.status === 'deleted') {
      files.push({ path: change.path, status: 'deleted', size: 0 })
      continue
    }
    const fingerprinted = await readProjectFile(root, change.path).catch((error: unknown) => {
      if (error instanceof ExcludedProjectFile) return null
      throw error
    })

    if (!fingerprinted) {
      skipped++
      continue
    }

    bytes += fingerprinted.size
    if (bytes > MAX_TOTAL_BYTES) throw new Error('Project change manifest exceeds size limit')
    files.push({
      path: change.path,
      status: change.status,
      size: fingerprinted.size,
      sha256: fingerprinted.sha256,
    })
  }

  return { files, bytes, skipped }
}

export async function sameAuthorizedProjectFolder(folder: string, activePath: string) {
  try {
    return (await realpath(folder)) === (await realpath(activePath))
  } catch {
    return false
  }
}

/** Upload only a manifest-listed relative file after resolving its project identity locally. */
export async function uploadProjectChange(input: {
  folder: string
  path: string
  size: number
  sha256: string
  url: string
}) {
  if (!safeRelativePath(input.path) || !Number.isSafeInteger(input.size) || input.size < 0)
    throw new Error('Invalid project file')
  const root = await realpath(input.folder)
  const listed = await inspectGitLarge(
    root,
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ':(literal)' + input.path,
  )

  if (listed !== input.path + '\0') throw new Error('File no longer included')
  const file = await readProjectFile(root, input.path)

  if (file.size !== input.size || file.sha256 !== input.sha256)
    throw new Error('Project file changed')
  const url = new URL(input.url)

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Invalid upload URL')
  const response = await fetch(url, { method: 'PUT', body: file.bytes, redirect: 'error' })

  if (!response.ok) throw new Error('Project file upload failed')

  return { size: file.size, sha256: file.sha256 }
}
