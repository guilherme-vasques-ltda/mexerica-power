// A rename Git cannot link, or a piece pasted into another file, still carries its lines.
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'

import { ignoredFiles } from './ignored.ts'

import type { Git } from './changes.ts'

// Shorter lines, such as a lone bracket, repeat everywhere.
const MIN_LINE = 12
const MAX_FILE_BYTES = 256 * 1024

function add(lines: Set<string>, text: string) {
  for (const line of text.split('\n')) {
    const trimmed = line.trim()

    if (trimmed.length >= MIN_LINE) lines.add(trimmed)
  }
}

/** The lines of these Git objects and of the ignored files on disk in these checkouts. */
export async function privateLines(git: Git, objects: string[], roots: string[]) {
  const lines = new Set<string>()

  if (objects.length > 0)
    add(lines, await git(['cat-file', '--batch'], objects.map((oid) => `${oid}\n`).join('')))
  for (const root of roots)
    for (const name of await ignoredFiles(root)) {
      const file = path.join(root, name)
      const stat = await lstat(file)

      if (stat.isFile() && stat.size <= MAX_FILE_BYTES) add(lines, await readFile(file, 'utf8'))
    }

  return lines
}

/** Whether any line of a patch, added, removed or around them, is one of these. */
export const repeats = (patch: string, lines: Set<string>) =>
  patch.split('\n').some((line) => lines.has(line.slice(1).trim()))
