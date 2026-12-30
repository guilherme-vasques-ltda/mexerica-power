// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { guardSkillContent } from '@/mexerica/skill-archive/write-guard'
import { AppError } from '@/lib/errors'
import {
  checkStoredSkill,
  readSkillSnapshotObject,
  restoreSkillSnapshot,
  sameSkillEtags,
  skillSnapshotChanged,
} from '@/mexerica/skill-validation/store-snapshot'
import { gateSkillMutation, gateSkillReplay } from '@/mexerica/skill-approval/gate'

import { skillMetadataRepository } from '../metadata'
import { normalizeSkillScope, skillObjectKey } from '../scope'
import { PreconditionFailedError } from '../write-condition'

import {
  assertSkillNameNotBuiltinOverlay,
  etagsByRelativeKey,
  listSkillPackageObjects,
  refreshScopeAfterMutation,
  requireSkillsStore,
  skillNameFromObjectKey,
  toApiObject,
  validateSkillObjectKey,
} from './shared'
import { MAX_SKILL_UPLOAD_BYTES } from './types'

import type { SkillMutationAction } from '../metadata'
import type { WriteCondition } from '../write-condition'
import type { SkillMutationContext, SkillObject, SkillObjectWrite } from './types'
import type { SkillReadinessWarning } from '@/mexerica/skill-validation/readiness'
import type { PriorSkillObject } from '@/mexerica/skill-validation/store-snapshot'
export async function putSkillObject(
  scope: string,
  key: string,
  body: Buffer,
  contentType: string | null | undefined,
  context: SkillMutationContext,
): Promise<SkillObject & { warnings: SkillReadinessWarning[] }> {
  let warnings: SkillReadinessWarning[] = []
  const [saved] = await putSkillObjects(scope, [{ key, body, contentType }], context, {
    stageAttachment: true,
    onReadiness: (found) => {
      warnings = found
    },
  })

  if (!saved) throw new Error('Skill object mutation completed without an object')

  return { ...saved, warnings }
}

/**
 * Validate the projected package before writing one or more objects for one skill.
 * S3 owns bytes; Mongo owns provenance. The intent lands before the first S3
 * write, and the service restores prior bytes when a later write fails.
 */
export async function putSkillObjects(
  scope: string,
  writes: SkillObjectWrite[],
  context: SkillMutationContext,
  /** ETags the caller last saw, by object key; a key absent here must not exist yet. */
  options: {
    expectedEtags?: Record<string, string>
    removeKeys?: string[]
    stageAttachment?: boolean
    onReadiness?: (warnings: SkillReadinessWarning[]) => void
  } = {},
): Promise<SkillObject[]> {
  if (writes.length === 0) {
    throw new AppError(400, 'invalid_input', 'At least one skill object is required')
  }
  const normalized = normalizeSkillScope(scope)
  const normalizedWrites = writes.map((write) => {
    if (write.body.byteLength > MAX_SKILL_UPLOAD_BYTES) {
      throw new AppError(
        413,
        'skill_upload_too_large',
        `Upload exceeds ${String(MAX_SKILL_UPLOAD_BYTES)} bytes`,
      )
    }
    const key = validateSkillObjectKey(write.key)
    const skillName = skillNameFromObjectKey(key)

    if (!skillName) {
      throw new AppError(400, 'invalid_input', 'key must be skills/<name>/...')
    }

    return { ...write, key, skillName }
  })
  const skillNames = new Set(normalizedWrites.map((write) => write.skillName))

  if (skillNames.size !== 1) {
    throw new AppError(400, 'invalid_input', 'A skill mutation may only change one skill package')
  }
  if (new Set(normalizedWrites.map((write) => write.key)).size !== normalizedWrites.length) {
    throw new AppError(400, 'invalid_input', 'Duplicate object keys in one skill mutation')
  }
  const skillName = normalizedWrites[0]!.skillName

  await assertSkillNameNotBuiltinOverlay(skillName)
  await using _content = await guardSkillContent(normalized, skillName)

  const s3 = requireSkillsStore(normalized)
  const repository = skillMetadataRepository()
  const mutationId = context.mutationId ?? randomUUID()
  const previousResult = await repository.getResult(mutationId)
  const beforeObjects = await listSkillPackageObjects(s3, normalized, skillName)
  const beforeEtags = etagsByRelativeKey(normalized, beforeObjects)
  const beforeByKey = new Map(beforeObjects.map((object) => [object.key, object]))
  const writesByKey = new Map(normalizedWrites.map(({ key, body }) => [key, body]))
  const removeKeys = new Set(options.removeKeys)
  const keyPrefix = `skills/${skillName}/`

  if ([...removeKeys].some((key) => !key.startsWith(keyPrefix) || writesByKey.has(key)))
    throw new AppError(400, 'invalid_input', 'Invalid skill replacement')

  if (previousResult) {
    await gateSkillReplay(previousResult, normalized, skillName, context.actor)
    if (previousResult.status !== 'applied') {
      throw new AppError(
        409,
        'skill_mutation_already_finished',
        'The skill change already finished',
      )
    }
    const leftByUpdate =
      options.removeKeys &&
      Object.entries(beforeEtags).every(([key, etag]) => previousResult.afterEtags[key] === etag)

    if (
      previousResult.scope !== normalized ||
      previousResult.skillName !== skillName ||
      (!sameSkillEtags(beforeEtags, previousResult.afterEtags) && !leftByUpdate)
    )
      throw skillSnapshotChanged()
    const replayScan = await checkStoredSkill(
      normalized,
      keyPrefix,
      beforeObjects,
      new Map(),
      s3.getObjectBody.bind(s3),
      removeKeys,
      options.stageAttachment,
    )

    options.onReadiness?.(replayScan.warnings)
    const replayed: SkillObject[] = []

    for (const write of normalizedWrites) {
      const head = await s3.headObject(skillObjectKey(normalized, write.key))

      if (!head) {
        throw new AppError(
          409,
          'skill_mutation_state_changed',
          'The saved skill no longer has the same files',
        )
      }
      replayed.push(
        toApiObject(normalized, {
          key: skillObjectKey(normalized, write.key),
          size: head.size,
          etag: head.etag,
          lastModified: head.lastModified,
        }),
      )
    }

    return replayed
  }

  if (options.expectedEtags && !sameSkillEtags(options.expectedEtags, beforeEtags))
    throw skillSnapshotChanged()
  const scan = await checkStoredSkill(
    normalized,
    keyPrefix,
    beforeObjects,
    writesByKey,
    s3.getObjectBody.bind(s3),
    removeKeys,
    options.stageAttachment,
  )

  options.onReadiness?.(scan.warnings)
  const conditionFor = (key: string): WriteCondition => {
    const etag = beforeEtags[key]

    return etag ? { ifMatch: etag } : { ifNoneMatch: '*' }
  }
  const action: SkillMutationAction = beforeObjects.length === 0 ? 'create' : 'update'
  const changedKeys = [...writesByKey.keys(), ...removeKeys]
  const mutation = {
    mutationId,
    scope: normalized,
    skillName,
    action,
    actor: context.actor,
    changedKeys,
    beforeEtags,
  }

  const prior = new Map<string, PriorSkillObject | null>()

  for (const key of changedKeys) {
    const s3Key = skillObjectKey(normalized, key)
    const previous = beforeByKey.get(s3Key)

    if (!previous) {
      prior.set(key, null)
      continue
    }
    const head = await s3.headObject(s3Key)

    if (head?.etag !== previous.etag) throw skillSnapshotChanged()
    prior.set(key, {
      body: await readSkillSnapshotObject(previous, s3.getObjectBody.bind(s3)),
      contentType: head.contentType,
    })
  }
  const listEtags = async () =>
    etagsByRelativeKey(normalized, await listSkillPackageObjects(s3, normalized, skillName))

  if (!sameSkillEtags(beforeEtags, await listEtags())) throw skillSnapshotChanged()
  const held = await gateSkillMutation(mutation, normalizedWrites, removeKeys)

  if (held) return held
  await repository.begin(mutation)

  const saved: SkillObject[] = []
  const removed: string[] = []
  const afterEtags = { ...beforeEtags }

  try {
    for (const write of normalizedWrites) {
      const etag = await s3.putObject(
        skillObjectKey(normalized, write.key),
        write.body,
        write.contentType,
        conditionFor(write.key),
      )

      afterEtags[write.key] = etag
      saved.push({
        key: write.key,
        size: write.body.byteLength,
        etag,
        lastModified: new Date().toISOString(),
      })
    }
    for (const key of removeKeys) {
      const etag = beforeEtags[key]

      if (!etag) continue
      await s3.deleteObject(skillObjectKey(normalized, key), { ifMatch: etag })
      removed.push(key)
      delete afterEtags[key]
    }
    if (!sameSkillEtags(afterEtags, await listEtags())) throw skillSnapshotChanged()
  } catch (err) {
    const restored = await restoreSkillSnapshot(s3, normalized, prior, saved, removed)

    await refreshScopeAfterMutation(normalized)
    if (restored) {
      await repository.fail({ ...mutation, error: 'skill_write_failed' })
      if (err instanceof PreconditionFailedError) throw skillSnapshotChanged()
      if (err instanceof AppError && err.code === 'skill_edited') throw err
      throw new Error('The skill could not be saved')
    }

    const afterObjects = await listSkillPackageObjects(s3, normalized, skillName)
    const error = 'The skill could not be saved or fully restored'

    await repository.complete({
      ...mutation,
      status: 'partial',
      recordStatus: afterObjects.length > 0 ? 'active' : 'deleted',
      createdNew: beforeObjects.length === 0,
      afterEtags: etagsByRelativeKey(normalized, afterObjects),
      error,
      scan: null,
    })
    throw new AppError(500, 'skill_write_partial', error)
  }

  await repository.complete({
    ...mutation,
    status: 'applied',
    recordStatus: 'active',
    createdNew: beforeObjects.length === 0,
    afterEtags,
    scan: scan.hasEntry ? { digest: scan.digest, policy: scan.policy } : null,
  })
  await refreshScopeAfterMutation(normalized)

  return saved
}
