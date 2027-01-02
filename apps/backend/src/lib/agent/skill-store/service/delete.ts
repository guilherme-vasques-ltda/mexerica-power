// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { forgetHeldSkill, gateSkillDelete } from '@/mexerica/skill-approval/gate'
import { isSkillScanRefusal } from '@/mexerica/skill-validation/problem'
import {
  checkStoredSkill,
  sameSkillEtags,
  skillSnapshotChanged,
} from '@/mexerica/skill-validation/store-snapshot'

import { skillMetadataRepository } from '../metadata'
import { normalizeSkillScope, skillObjectKey } from '../scope'
import { PreconditionFailedError } from '../write-condition'

import {
  etagsByRelativeKey,
  listSkillPackageObjects,
  refreshScopeAfterMutation,
  requireSkillsStore,
  scopeRelativeKey,
  skillNameFromObjectKey,
  skillObjectKeyForName,
  validateSkillName,
  validateSkillObjectKey,
} from './shared'
import { SKILL_OBJECT_KEY_PREFIX } from './types'

import type { DeleteSkillResult, SkillMutationContext } from './types'

export async function deleteSkillObject(
  scope: string,
  key: string,
  context: SkillMutationContext,
  /** The ETag the caller last saw: an object saved since is kept, and the delete fails. */
  options: { expectedEtag?: string } = {},
): Promise<void> {
  const { expectedEtag } = options
  const normalized = normalizeSkillScope(scope)
  const relKey = validateSkillObjectKey(key)
  const skillName = skillNameFromObjectKey(relKey)

  if (!skillName) {
    throw new AppError(400, 'invalid_input', 'key must be skills/<name>/...')
  }
  const s3Key = skillObjectKey(normalized, relKey)
  const s3 = requireSkillsStore(normalized)
  const repository = skillMetadataRepository()
  const mutationId = context.mutationId ?? randomUUID()
  const previousResult = await repository.getResult(mutationId)

  if (previousResult) {
    if (previousResult.status === 'applied') return
    throw new AppError(409, 'skill_mutation_already_finished', 'The skill change already finished')
  }
  const beforeObjects = await listSkillPackageObjects(s3, normalized, skillName)
  const head = await s3.headObject(s3Key)

  if (!head) {
    throw new AppError(404, 'skill_object_not_found', 'The skill file was not found')
  }
  const beforeEtags = etagsByRelativeKey(normalized, beforeObjects)

  if (beforeEtags[relKey] !== head.etag || (expectedEtag && expectedEtag !== head.etag))
    throw skillSnapshotChanged()
  const scan =
    beforeObjects.length > 1
      ? await checkStoredSkill(
          normalized,
          `skills/${skillName}/`,
          beforeObjects,
          new Map(),
          s3.getObjectBody.bind(s3),
          new Set([relKey]),
          { allowMissingEntry: true },
        ).catch((error: unknown) => {
          if (!isSkillScanRefusal(error)) throw error

          return null
        })
      : null

  if (
    !sameSkillEtags(
      beforeEtags,
      etagsByRelativeKey(normalized, await listSkillPackageObjects(s3, normalized, skillName)),
    )
  )
    throw skillSnapshotChanged()
  const mutation = {
    mutationId,
    scope: normalized,
    skillName,
    action: 'delete_object' as const,
    actor: context.actor,
    changedKeys: [relKey],
    beforeEtags,
  }

  await gateSkillDelete(mutation)
  await repository.begin(mutation)
  try {
    await s3.deleteObject(s3Key, { ifMatch: head.etag })
  } catch (err) {
    await repository.fail({ ...mutation, error: 'skill_delete_failed' })
    if (err instanceof PreconditionFailedError) throw skillSnapshotChanged()
    throw err
  }
  const afterObjects = await listSkillPackageObjects(s3, normalized, skillName)
  const expectedAfter = { ...beforeEtags }

  delete expectedAfter[relKey]
  const afterEtags = etagsByRelativeKey(normalized, afterObjects)
  const unchanged = sameSkillEtags(expectedAfter, afterEtags)

  await repository.complete({
    ...mutation,
    status: unchanged ? 'applied' : 'partial',
    recordStatus: afterObjects.length > 0 ? 'active' : 'deleted',
    createdNew: false,
    afterEtags,
    scan: unchanged && scan?.hasEntry ? { digest: scan.digest, policy: scan.policy } : null,
  })
  if (afterObjects.length === 0) await forgetHeldSkill(normalized, skillName)
  else if (relKey === skillObjectKeyForName(skillName, 'SKILL.md') && !afterEtags[relKey])
    await forgetHeldSkill(normalized, skillName, { restorationOnly: true })
  await refreshScopeAfterMutation(normalized)
  if (!unchanged) throw skillSnapshotChanged()
}

/** Delete every object under skills/<name>/ in one server-side batch (single cache refresh). */
export async function deleteSkillByName(
  scope: string,
  name: string,
  context: SkillMutationContext,
  options: { expectedEtags?: Record<string, string> } = {},
): Promise<DeleteSkillResult> {
  const normalized = normalizeSkillScope(scope)
  const skillName = validateSkillName(name)
  const s3 = requireSkillsStore(normalized)
  const repository = skillMetadataRepository()
  const mutationId = context.mutationId ?? randomUUID()
  const previousResult = await repository.getResult(mutationId)

  if (previousResult) {
    if (previousResult.status !== 'applied') {
      throw new AppError(
        409,
        'skill_mutation_already_finished',
        'The skill change already finished',
      )
    }

    return {
      name: skillName,
      deletedCount: previousResult.changedKeys.length,
      keys: previousResult.changedKeys,
    }
  }
  const prefix = `${normalized}/${SKILL_OBJECT_KEY_PREFIX}${skillName}/`
  const objects = await s3.listUnderPrefix(prefix)

  if (objects.length === 0) {
    throw new AppError(404, 'skill_not_found', 'The skill was not found')
  }
  const beforeEtags = etagsByRelativeKey(normalized, objects)

  if (options.expectedEtags && !sameSkillEtags(options.expectedEtags, beforeEtags))
    throw skillSnapshotChanged()

  const mutation = {
    mutationId,
    scope: normalized,
    skillName,
    action: 'delete_skill' as const,
    actor: context.actor,
    changedKeys: objects.map((object) => scopeRelativeKey(normalized, object.key)),
    beforeEtags,
  }

  await gateSkillDelete(mutation)
  await repository.begin(mutation)

  const keys: string[] = []

  try {
    for (const obj of objects) {
      await s3.deleteObject(obj.key, { ifMatch: obj.etag })
      keys.push(scopeRelativeKey(normalized, obj.key))
    }
  } catch {
    if (keys.length > 0) {
      try {
        await refreshScopeAfterMutation(normalized)
      } catch {
        // Best-effort cache refresh after a partial delete failure.
      }
    }
    const message =
      keys.length > 0
        ? 'Some of the skill files could not be deleted'
        : 'The skill could not be deleted'

    if (keys.length > 0) {
      const afterObjects = await listSkillPackageObjects(s3, normalized, skillName)

      await repository.complete({
        ...mutation,
        status: 'partial',
        recordStatus: afterObjects.length > 0 ? 'active' : 'deleted',
        createdNew: false,
        changedKeys: keys,
        afterEtags: etagsByRelativeKey(normalized, afterObjects),
        error: message,
        scan: null,
      })
    } else {
      await repository.fail({ ...mutation, error: message })
    }
    throw new AppError(500, 'skill_delete_partial', message)
  }

  await repository.complete({
    ...mutation,
    status: 'applied',
    recordStatus: 'deleted',
    createdNew: false,
    afterEtags: {},
    scan: null,
  })
  await refreshScopeAfterMutation(normalized)
  await forgetHeldSkill(normalized, skillName)

  return { name: skillName, deletedCount: keys.length, keys }
}
