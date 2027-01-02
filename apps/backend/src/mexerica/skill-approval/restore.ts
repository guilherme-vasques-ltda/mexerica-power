// An administrator can put an earlier text into the ordinary approval queue. Even
// under "allow", the live entry only changes through the separate approve action.
import { getSkillRecord } from '@/lib/agent/skill-store/metadata'
import {
  etagsByRelativeKey,
  listSkillPackageObjects,
  requireSkillsStore,
  skillObjectKeyForName,
} from '@/lib/agent/skill-store/service/shared'
import { skillObjectKey } from '@/lib/agent/skill-store/scope'
import {
  checkStoredSkill,
  readSkillSnapshotObject,
  skillSnapshotChanged,
} from '@/mexerica/skill-validation/store-snapshot'

import { keepEdit, editView } from './edits'
import { skillApprovalEnabled, skillApprovalStore, skillChangeWaiting } from './gate'
import { attachmentRevision } from './instruction-history'
import { skillRevision, teamOfSkillScope } from './policy'

import type { SkillApprovalStore } from './store'

export async function instructionVersions(scope: string, name: string) {
  if (!skillApprovalEnabled() || !teamOfSkillScope(scope)) return undefined
  const record = await getSkillRecord(scope, name)

  if (!record?.instructions?.length || record.status !== 'active' || !record.packageRevision)
    return undefined
  const key = skillObjectKeyForName(name, 'SKILL.md')
  const s3 = requireSkillsStore(scope)
  const files = await listSkillPackageObjects(s3, scope, name)
  const entry = files.find((file) => file.key === skillObjectKey(scope, key))
  const etags = etagsByRelativeKey(scope, files)

  if (!entry || entry.size > 100_000 || record.packageRevision !== skillRevision(etags))
    return undefined
  const current = await readSkillSnapshotObject(entry, s3.getObjectBody.bind(s3))
  const text = current.toString('utf8')
  const attachments = attachmentRevision(etags, key)

  return {
    current: text,
    base: record.revision,
    pending: Boolean(await skillApprovalStore().waiting(scope, name)),
    versions: record.instructions
      .filter((v) => v.text !== text)
      .map((v) => ({
        revision: v.revision,
        text: v.text,
        compatible: v.attachments === attachments,
      })),
  }
}

export type RestoreRequest = { name: string; base: number; revision: number }

export async function proposeRestore(
  store: SkillApprovalStore,
  teamId: string,
  scope: string,
  userId: string,
  { name, base, revision }: RestoreRequest,
) {
  const key = skillObjectKeyForName(name, 'SKILL.md')
  const record = await getSkillRecord(scope, name)
  const old = record?.instructions?.find((version) => version.revision === revision)

  if (
    !old ||
    !record ||
    record.status !== 'active' ||
    record.revision !== base ||
    teamOfSkillScope(scope) !== teamId
  )
    throw skillSnapshotChanged()
  if (await store.waiting(scope, name)) throw skillChangeWaiting()

  const s3 = requireSkillsStore(scope)
  const files = await listSkillPackageObjects(s3, scope, name)
  const etags = etagsByRelativeKey(scope, files)

  if (
    !etags[key] ||
    skillRevision(etags) !== record.packageRevision ||
    old.attachments !== attachmentRevision(etags, key)
  )
    throw skillSnapshotChanged()
  const body = Buffer.from(old.text)
  const scan = await checkStoredSkill(
    scope,
    `skills/${name}/`,
    files,
    new Map([[key, body]]),
    s3.getObjectBody.bind(s3),
  )

  if (scan.warnings.some((w) => w.code === 'missing_script')) throw skillSnapshotChanged()
  if (await store.waiting(scope, name)) throw skillChangeWaiting()
  const { edit } = await keepEdit(scope, etags, [{ key, body }], new Set(), undefined)

  await store.hold({
    scope,
    teamId,
    name,
    requestedBy: userId,
    source: 'desktop',
    requestedAt: new Date(),
    edit: { ...edit, restoredFrom: revision },
  })

  return {
    name,
    revision: editView(
      edit,
      files.map((file) => ({ ...file, key: file.key.slice(scope.length + 1) })),
    ).revision,
  }
}
