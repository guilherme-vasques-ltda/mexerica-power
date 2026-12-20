// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import path from 'node:path'

import { isInside } from './paths.ts'
import { missingFile } from './store.ts'

import type { ChangedFileView } from '../../src/mexerica/project-workspaces/contract.ts'
import type { Counts, TrackedDescriptor } from './task-changes-parse.ts'

export const MAX_FILES = 300
export const MAX_PATCH_BYTES = 200 * 1024
export const MAX_PATCH_LINES = 3000
export const MAX_TOTAL_PATCH_BYTES = 4 * 1024 * 1024
export const MAX_UNTRACKED_FILE_BYTES = 1024 * 1024

const generatedNames = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'cargo.lock',
  'gemfile.lock',
  'poetry.lock',
  'composer.lock',
  'go.sum',
])

function isGenerated(filePath: string) {
  const name = filePath.slice(filePath.lastIndexOf('/') + 1).toLowerCase()

  return generatedNames.has(name) || /\.min\.(?:js|css)$/.test(name) || name.endsWith('.map')
}

function splitLines(content: string) {
  if (!content) return []
  const lines = content.split('\n')

  if (content.endsWith('\n')) lines.pop()

  return lines
}

function buildUntrackedPatch(lines: string[], endsWithNewline: boolean) {
  if (lines.length === 0) return
  const body = lines.map((line) => `+${line}`).join('\n')
  const tail = endsWithNewline ? '\n' : '\n\\ No newline at end of file\n'

  return `@@ -0,0 +1,${lines.length} @@\n${body}${tail}`
}

function lineCount(patch: string) {
  const lines = patch.split('\n')

  return patch.endsWith('\n') ? lines.length - 1 : lines.length
}

export async function readUntracked(root: string, file: string) {
  const resolved = path.join(root, ...file.split('/'))

  if (!isInside(root, resolved) || resolved === root) throw new Error('Unexpected Git status path')
  let stat

  try {
    stat = await lstat(resolved)
  } catch (error) {
    if (missingFile(error)) return null
    throw error
  }
  if (!stat.isFile())
    return {
      path: file,
      status: 'added' as const,
      additions: 0,
      deletions: 0,
      omitted: 'special' as const,
    }
  const handle = await open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  let buffer: Buffer
  let bytesRead = 0

  try {
    const opened = await handle.stat()

    if (!opened.isFile() || opened.ino !== stat.ino) throw new Error('Unexpected Git status path')
    buffer = Buffer.alloc(Math.min(opened.size, MAX_UNTRACKED_FILE_BYTES))
    if (buffer.length > 0) bytesRead = (await handle.read(buffer, 0, buffer.length, 0)).bytesRead
  } finally {
    await handle.close()
  }
  const content = buffer.subarray(0, bytesRead)
  const generated = isGenerated(file)
  const binary = content.subarray(0, 8000).includes(0)

  if (binary)
    return {
      path: file,
      status: 'added' as const,
      additions: 0,
      deletions: 0,
      omitted: 'binary' as const,
    }
  const text = content.toString('utf8')
  const lines = splitLines(text)
  const entry: ChangedFileView = {
    path: file,
    status: 'added',
    additions: lines.length,
    deletions: 0,
  }

  if (generated) {
    entry.omitted = 'generated'

    return entry
  }
  if (stat.size > bytesRead || lines.length > MAX_PATCH_LINES) {
    entry.omitted = 'tooLarge'

    return entry
  }
  const patch = buildUntrackedPatch(lines, text.endsWith('\n'))

  if (!patch) return entry
  if (Buffer.byteLength(patch) > MAX_PATCH_BYTES) {
    entry.omitted = 'tooLarge'

    return entry
  }
  entry.patch = patch

  return entry
}

export function trackedEntries(
  selected: TrackedDescriptor[],
  counts: Map<string, Counts>,
  patches: Map<string, string>,
  patchesTooLarge = false,
) {
  return selected.map((descriptor): ChangedFileView => {
    const stat = counts.get(descriptor.path) ?? { additions: 0, deletions: 0, binary: false }
    const entry: ChangedFileView = {
      path: descriptor.path,
      ...(descriptor.previousPath ? { previousPath: descriptor.previousPath } : {}),
      status: descriptor.status,
      additions: stat.additions,
      deletions: stat.deletions,
    }

    if (isGenerated(descriptor.path)) {
      entry.omitted = 'generated'

      return entry
    }
    if (stat.binary) {
      entry.omitted = 'binary'

      return entry
    }
    const patch = patches.get(descriptor.path)

    if (patchesTooLarge) entry.omitted = 'tooLarge'
    if (!patch) return entry
    if (Buffer.byteLength(patch) > MAX_PATCH_BYTES || lineCount(patch) > MAX_PATCH_LINES) {
      entry.omitted = 'tooLarge'

      return entry
    }
    entry.patch = patch

    return entry
  })
}

export function limitTotalPatches(files: ChangedFileView[]) {
  let used = 0
  let truncated = false
  let exhausted = false

  for (const file of files) {
    if (!file.patch) continue
    const size = Buffer.byteLength(file.patch)

    if (exhausted || used + size > MAX_TOTAL_PATCH_BYTES) {
      delete file.patch
      file.omitted = 'tooLarge'
      truncated = true
      exhausted = true
      continue
    }
    used += size
  }

  return truncated
}
