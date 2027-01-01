// Copies never alter the project, mark a round undone or accept a destination from the caller.
import { randomUUID } from 'node:crypto'
import path from 'node:path'

import { zipSync } from 'fflate'

import { source, validRel, writeNew } from './restore-fs.ts'

import type { CheckpointRecord, Folder } from './types.ts'

export async function exportRound(
  folder: Folder,
  record: CheckpointRecord,
  rels: string[],
  downloads: string,
  valid: () => boolean,
) {
  const contents: Record<string, Uint8Array> = Object.create(null)
  let size = 0

  for (const rel of rels) {
    const file = record.files.find((candidate) => candidate.rel === rel)

    if (
      !valid() ||
      !validRel(rel) ||
      rel.includes(':') ||
      rel.split('/').some((part) => /[ .]$/.test(part)) ||
      !file?.before ||
      file.change === 'created' ||
      file.skip
    )
      return null
    const data = await source(folder.vault, file.before)

    if (typeof data === 'string') return null
    size += data.length
    if (size > 25 * 1024 * 1024) return null
    contents[rel] = data
  }
  if (!valid() || !rels.length || Object.keys(contents).length !== rels.length) return null
  const name = 'Mexerica-' + randomUUID() + '.zip'
  const archive = Buffer.from(zipSync(contents, { level: 0 }))

  if (!valid()) return null
  await writeNew(path.join(downloads, name), archive, 0o600)

  return { ok: true as const, archive: name }
}
