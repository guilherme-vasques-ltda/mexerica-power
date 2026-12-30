// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  backfillLegacySkillRecord,
  getSkillRecord,
  listSkillRecords,
  skillRecords,
} from '@/lib/agent/skill-store/metadata'
import { incompleteSkillPublications } from '@/lib/agent/skill-store/metadata-queries'
import { normalizeSkillScope } from '@/lib/agent/skill-store/scope'
import {
  listSkillPackageObjects,
  requireSkillsStore,
  validateSkillName,
} from '@/lib/agent/skill-store/service/shared'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { gateSkillArchive } from '@/mexerica/skill-approval/gate'
import { locks, skillsBusy } from '@/mexerica/skill-packs/locks'
import { holdSkills } from '@/mexerica/skill-packs/pack-writes'
import { provenance } from '@/mexerica/skill-packs/provenance'

import { archiveVersion } from './version'
import { holdSkillContent } from './write-guard'

export const MAX_SKILL_ARCHIVE_BATCH = 50

type Target = { name: string; version: string }

type Outcome = {
  name: string
  status: 'applied' | 'refused' | 'unconfirmed'
}

export async function changeSkillArchive(
  scope: string,
  targets: Target[],
  archived: boolean,
  mutationId: string,
  userId: string,
): Promise<Outcome[]> {
  const normalized = normalizeSkillScope(scope)
  const unique = new Map(targets.map((target) => [validateSkillName(target.name), target.version]))
  const results: Outcome[] = []

  for (const [name, version] of unique) {
    let status: Outcome['status'] = 'applied'

    try {
      await setArchived(normalized, name, version, archived, mutationId, userId)
    } catch (error) {
      status = error instanceof AppError && error.status < 500 ? 'refused' : 'unconfirmed'
      if (status === 'unconfirmed') logError('mexerica.skill_archive.change_failed', error)
    }
    results.push({ name, status })
  }

  return results
}

async function setArchived(
  scope: string,
  name: string,
  version: string,
  archived: boolean,
  mutationId: string,
  userId: string,
) {
  // A GitHub, linked or pack update owns the outer lock through its origin write.
  // Other callers own the content lock for the duration of the underlying write.
  await using _outer = await holdSkills(scope, [name], { locks })
  await using _content = await holdSkillContent(scope, name)
  await gateSkillArchive(scope, name, userId)
  let record = await getSkillRecord(scope, name)

  if (
    record?.archive?.mutationId === mutationId &&
    record.archive.archived === archived &&
    record.archive.userId === userId
  )
    return
  if (archiveVersion(record) !== version) throw skillArchiveChanged()
  const objects = await listSkillPackageObjects(requireSkillsStore(scope), scope, name)

  if (record?.status === 'deleted' || objects.length === 0)
    throw new AppError(404, 'skill_not_found', 'This skill is no longer in the library')
  if ((record?.archive?.archived ?? false) === archived) return
  const [unsettled, pending] = await Promise.all([
    provenance.unsettled(scope, [name]),
    incompleteSkillPublications(scope, [name]),
  ])

  if (unsettled.length || pending.has(name)) throw skillsBusy()
  if (!record) {
    const dates = objects.flatMap((object) =>
      object.lastModified ? [object.lastModified.getTime()] : [],
    )

    await backfillLegacySkillRecord({
      scope,
      name,
      lastModified: dates.length ? new Date(Math.max(...dates)) : null,
    })
    record = await getSkillRecord(scope, name)
  }
  if (!record || archiveVersion(record) !== version) throw skillArchiveChanged()
  const changed = await skillRecords().updateOne(
    {
      _id: record._id,
      status: 'active',
      revision: record.revision,
      'archive.mutationId': record.archive?.mutationId ?? { $exists: false },
    },
    { $set: { archive: { archived, mutationId, updatedAt: new Date(), userId } } },
  )

  if (!changed.matchedCount) throw skillArchiveChanged()
}

function skillArchiveChanged() {
  return new AppError(409, 'skill_archive_changed', 'This skill changed since the list opened')
}

/** Reconciles a lost reply without depending on an absent row in a truncated manifest. */
export async function confirmedSkillArchiveChanges(
  scope: string,
  names: string[],
  mutationId: string,
  archived: boolean,
  userId: string,
): Promise<string[]> {
  const records = await listSkillRecords(scope, names.map(validateSkillName))

  return records
    .filter(
      (record) =>
        record.status === 'active' &&
        record.archive?.mutationId === mutationId &&
        record.archive.archived === archived &&
        record.archive.userId === userId,
    )
    .map((record) => record.name)
}
