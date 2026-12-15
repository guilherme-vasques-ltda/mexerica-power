import { skillObjectKey } from '@/lib/agent/skill-store/scope'
import { PreconditionFailedError } from '@/lib/agent/skill-store/write-condition'
import { AppError } from '@/lib/errors'

import { requireSkillPass, scanProblem, scanProblemError } from './problem'
import { exceedsSkillScanLimits, scanSkill } from './scan'

import type { SkillObject } from '@/lib/agent/skill-store/service/types'
import type { SkillsS3Client, SkillS3Object } from '@/lib/agent/skill-store/skills-s3'

type Read = SkillsS3Client['getObjectBody']
type Listed = Pick<SkillS3Object, 'key' | 'etag' | 'size'>
export type PriorSkillObject = { body: Buffer; contentType: string | null }

export async function restoreSkillSnapshot(
  s3: SkillsS3Client,
  scope: string,
  prior: ReadonlyMap<string, PriorSkillObject | null>,
  saved: SkillObject[],
  removed: string[],
): Promise<boolean> {
  let restored = true

  for (const key of removed.toReversed()) {
    const old = prior.get(key)

    if (!old) continue
    try {
      await s3.putObject(skillObjectKey(scope, key), old.body, old.contentType, {
        ifNoneMatch: '*',
      })
    } catch (error) {
      if (!(error instanceof PreconditionFailedError)) restored = false
    }
  }
  for (const { key, etag } of saved.toReversed()) {
    const old = prior.get(key)
    const stored = skillObjectKey(scope, key)
    const mine = { ifMatch: etag }

    try {
      if (old) await s3.putObject(stored, old.body, old.contentType, mine)
      else await s3.deleteObject(stored, mine)
    } catch (error) {
      if (!(error instanceof PreconditionFailedError)) restored = false
    }
  }

  return restored
}

export const skillSnapshotChanged = () =>
  new AppError(409, 'skill_edited', 'The skill changed during the check. Try again.')

export function sameSkillEtags(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a)

  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
  )
}

export async function readSkillSnapshotObject(object: Listed, read: Read): Promise<Buffer> {
  try {
    if (!object.etag || exceedsSkillScanLimits([object.size]))
      throw new Error('Invalid skill snapshot metadata')
    const bytes = await read(object.key, { ifMatch: object.etag, maxBytes: object.size })

    if (bytes.byteLength !== object.size) throw new Error('Skill snapshot size changed')

    return bytes
  } catch {
    throw scanProblemError(scanProblem('incomplete'))
  }
}

export async function checkStoredSkill(
  scope: string,
  keyPrefix: string,
  before: readonly Listed[],
  writes: ReadonlyMap<string, Buffer>,
  read: Read,
  removals: ReadonlySet<string> = new Set(),
  allowMissingEntry = false,
) {
  const unchanged = before.filter((object) => {
    const key = object.key.slice(scope.length + 1)

    return !writes.has(key) && !removals.has(key)
  })
  const sizes = [
    ...unchanged.map((object) => object.size),
    ...[...writes.values()].map((body) => body.length),
  ]

  if (exceedsSkillScanLimits(sizes)) throw scanProblemError(scanProblem('incomplete'))
  const content = new Map<string, Buffer>()
  const prefix = `${scope}/${keyPrefix}`

  for (const object of unchanged) {
    if (!object.key.startsWith(prefix)) throw scanProblemError(scanProblem('incomplete'))
    content.set(object.key.slice(prefix.length), await readSkillSnapshotObject(object, read))
  }
  for (const [key, body] of writes) {
    if (!key.startsWith(keyPrefix)) throw scanProblemError(scanProblem('incomplete'))
    content.set(key.slice(keyPrefix.length), body)
  }
  const scan = await scanSkill(content, { allowMissingEntry, sourcePath: keyPrefix.split('/')[1] })

  requireSkillPass(scan)

  return { ...scan, hasEntry: content.has('SKILL.md') }
}
