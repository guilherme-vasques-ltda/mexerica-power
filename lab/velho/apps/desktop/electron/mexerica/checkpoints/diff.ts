// What a round changed (MEP-1305): two scans of the same folder, compared by content.
import { byCodePoint } from './walk.ts'

import type { ChangedFile, FolderIndex, SkipReason } from './types.ts'

const fileOf = (entry: FolderIndex[string] | undefined) =>
  entry?.kind === 'file' ? entry : undefined

export function compare(before: FolderIndex, after: FolderIndex): ChangedFile[] {
  const changes: ChangedFile[] = []

  for (const rel of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort(
    byCodePoint,
  )) {
    const was = before[rel]
    const now = after[rel]

    if (was?.kind === 'dir' && now?.kind === 'dir') continue
    if (!was && now?.kind === 'dir') continue
    if (was?.kind === 'dir' && !now) continue
    const a = fileOf(was)
    const b = fileOf(now)
    const special = (was && !a && was.kind !== 'dir') || (now && !b && now.kind !== 'dir')

    if (special) {
      if (was?.kind === now?.kind && was.size === now.size && was.mtimeMs === now.mtimeMs) continue
      changes.push(change(rel, a, b, 'link_or_special'))
      continue
    }
    if (a && b) {
      // `no_copy` after the round: the file was being written as it was read.
      const same = a.hash && b.hash ? a.hash === b.hash : statSame(a, b) && b.skip !== 'no_copy'

      if (!same) changes.push(change(rel, a, b, a.hash ? (b.skip ?? null) : (a.skip ?? 'no_copy')))
      continue
    }
    if (b) changes.push(change(rel, undefined, b, b.skip ?? null))
    else if (a) changes.push(change(rel, a, undefined, a.hash ? null : (a.skip ?? 'no_copy')))
  }

  return changes
}

type Times = Pick<FolderIndex[string], 'size' | 'mtimeMs' | 'ctimeMs' | 'ino'>

const statSame = (a: Times, b: Times) =>
  a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && a.ino === b.ino

function change(
  rel: string,
  a: FolderIndex[string] | undefined,
  b: FolderIndex[string] | undefined,
  skip: SkipReason | null,
): ChangedFile {
  return {
    rel,
    change: !a ? 'created' : !b ? 'deleted' : 'modified',
    before: a?.hash ?? null,
    after: b?.hash ?? null,
    size: b?.size ?? a?.size ?? 0,
    mode: (a ?? b)?.mode ?? 0o644,
    skip,
  }
}

export { statSame }
