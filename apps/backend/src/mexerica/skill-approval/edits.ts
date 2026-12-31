// A member's change to an approved team skill under "Ask for approval" (MEP-1310). The changed
// files are kept outside `skills/`, so delivery, the Bot's skill list and the sync keep reading
// only the approved version until an administrator approves the change.
import { byCodeUnit } from '@/lib/agent/sort-order'
import { getSkillsStore } from '@/lib/agent/skill-store/skills-s3'
import { sameSkillEtags } from '@/mexerica/skill-validation/store-snapshot'

import { skillRevision } from './policy'

import type { HeldEdit } from './policy'
import type { SkillObject, SkillObjectWrite } from '@/lib/agent/skill-store/service/types'

/** Where a held edit keeps a changed file: beside the store's `skills/`, never under it. */
export const keptKey = (scope: string, key: string) => `${scope}/mexerica-pending/${key}`

/** A saved object of a held edit; the app and the Bot read it as "waiting for approval". */
export type HeldObject = SkillObject & { pendingApproval: true }

export const heldForApproval = (saved: readonly SkillObject[]) =>
  saved.some((object) => (object as Partial<HeldObject>).pendingApproval === true)

const etagsOf = (files: { key: string; etag: string }[]) =>
  Object.fromEntries(files.map((file) => [file.key, file.etag]))

/** Deletes kept files, trying each one; returns how many could not be deleted, and says so. */
export async function dropKept(scope: string, keys: Iterable<string>): Promise<number> {
  const s3 = getSkillsStore({ scope })
  let failed = 0

  for (const key of keys)
    await s3.deleteObject(keptKey(scope, key)).catch(() => {
      failed += 1
    })
  if (failed > 0) console.warn('[skill-approval] kept files not deleted', failed)

  return failed
}

/**
 * Adds one write to the edit waiting for `before` (the approved files now). An edit made on
 * an older approved version is dropped and this one starts over from the current version. So
 * does a whole new version (`replaces`): a file only the waiting one had must not stay.
 */
export async function keepEdit(
  scope: string,
  before: Record<string, string>,
  writes: readonly SkillObjectWrite[],
  removeKeys: ReadonlySet<string>,
  waiting: HeldEdit | undefined,
  replaces = false,
): Promise<{ edit: HeldEdit; saved: HeldObject[]; continued: boolean }> {
  const current =
    waiting && !replaces && sameSkillEtags(etagsOf(waiting.base), before) ? waiting : undefined
  const changed = new Map(current?.changed.map((file) => [file.key, file]))
  const removed = new Set(current?.removed)
  const saved: HeldObject[] = []

  if (waiting && !current)
    await dropKept(
      scope,
      waiting.changed.map((file) => file.key),
    )
  for (const write of writes) {
    const etag = await getSkillsStore({ scope }).putObject(
      keptKey(scope, write.key),
      write.body,
      write.contentType,
    )

    changed.set(write.key, { key: write.key, size: write.body.byteLength, etag })
    removed.delete(write.key)
    saved.push({
      key: write.key,
      size: write.body.byteLength,
      etag,
      lastModified: new Date().toISOString(),
      pendingApproval: true,
    })
  }
  for (const key of removeKeys) {
    if (changed.delete(key)) await dropKept(scope, [key])
    if (before[key]) removed.add(key)
  }

  return {
    edit: {
      base: Object.entries(before).map(([key, etag]) => ({ key, etag })),
      changed: [...changed.values()],
      removed: [...removed],
    },
    saved,
    continued: Boolean(current),
  }
}

export type EditChange = { key: string; change: 'added' | 'changed' | 'removed' }

type PackageFile = { key: string; size: number; etag: string }

/**
 * The version an administrator reviews: the approved files with the edit applied, what the edit
 * does to each file it touches, and the revision an approval must name. The revision covers the
 * approved files too, so a change to them since the review needs a new review.
 */
export function editView(
  edit: HeldEdit,
  live: PackageFile[],
): { files: { key: string; size: number }[]; changes: EditChange[]; revision: string } {
  const changed = new Map(edit.changed.map((file) => [file.key, file]))
  const removed = new Set(edit.removed)
  const liveEtags = new Map(live.map((file) => [file.key, file.etag]))
  const files: { key: string; size: number }[] = []
  const changes: EditChange[] = []
  const etags: Record<string, string> = {}

  for (const file of live) {
    if (changed.has(file.key)) continue
    if (removed.has(file.key)) {
      changes.push({ key: file.key, change: 'removed' })
      etags[file.key] = `${file.etag}>`
      continue
    }
    files.push({ key: file.key, size: file.size })
    etags[file.key] = file.etag
  }
  for (const file of changed.values()) {
    files.push({ key: file.key, size: file.size })
    changes.push({ key: file.key, change: liveEtags.has(file.key) ? 'changed' : 'added' })
    etags[file.key] = `${liveEtags.get(file.key) ?? ''}>${file.etag}`
  }
  const byKey = (a: { key: string }, b: { key: string }) => byCodeUnit(a.key, b.key)

  return {
    files: files.toSorted(byKey),
    changes: changes.toSorted(byKey),
    revision: skillRevision(etags),
  }
}
