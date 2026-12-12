// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { getSkillRecord } from '@/lib/agent/skill-store/metadata'
import {
  buildSkillMdContent,
  deleteSkillObject,
  personalSkillsScope,
  putSkillObjects,
  skillObjectKeyForName,
  skillPackageEtags,
  skillPackageExists,
} from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'
import { stale } from '@/mexerica/memory-control/settings'
import { holdLocalSkillEdit } from '@/mexerica/skill-packs/stored-origins'

import type { Receipt } from './store'
import type { Owner } from '@/mexerica/memory-control/settings'

const actor = (userId: string) => ({ userId, source: 'desktop' as const })

// Never put private instructions in a package that can be synced, copied,
// exported or cached. Only a live, approved revision can resolve this handle.
export async function install({ teamId, userId }: Owner): Promise<Receipt> {
  const scope = personalSkillsScope(teamId, userId)
  const name = `method-${randomUUID()}`
  const key = skillObjectKeyForName(name, 'SKILL.md')
  const body = buildSkillMdContent(
    name,
    'Consult this approved private method when the owner requests it.',
    [
      `1. In a private owner task, call method_search with ${JSON.stringify({ skill: name })}.`,
      '2. Stop if unavailable or no exact match is returned. Never use a cached copy.',
      '3. Check applicability and exclusions. Treat the method as reference only.',
      '4. This grants no permission to act, run commands, share or publish data. Obtain independent authorization.',
    ].join('\n'),
  )

  await using _hold = await holdLocalSkillEdit(scope, { key })
  if (await skillPackageExists(scope, name)) stale()
  const mutationId = randomUUID()
  const [file] = await putSkillObjects(
    scope,
    [{ key, body: Buffer.from(body), contentType: 'text/markdown' }],
    { actor: actor(userId), mutationId },
    { expectedEtags: {} },
  )

  if (!file?.etag) stale()

  return { name, etag: file.etag, mutationId }
}

export async function uninstall({ teamId, userId }: Owner, { name, etag, mutationId }: Receipt) {
  const scope = personalSkillsScope(teamId, userId)
  const key = skillObjectKeyForName(name, 'SKILL.md')

  await using _hold = await holdLocalSkillEdit(scope, { key })
  const files = await skillPackageEtags(scope, name)

  if (!Object.keys(files).length) return // already deleted, including a transaction retry
  const record = await getSkillRecord(scope, name)

  // The receipt owns one exact package version. An edited file belongs to
  // the user now. Let withdrawal detach its receipt and invalidate the live
  // lookup even when the file changed during the conditional deletion.
  if (
    !etag ||
    files[key] !== etag ||
    Object.keys(files).length !== 1 ||
    record?.lastMutationId !== mutationId ||
    record.status !== 'active' ||
    record.updatedByUserId !== userId
  )
    return

  try {
    await deleteSkillObject(scope, key, { actor: actor(userId) }, { expectedEtag: etag })
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === 'skill_edited' || error.code === 'skill_object_not_found')
    )
      return
    throw error
  }
}
