import { createHash } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'

import { listSkillRecords } from '@/lib/agent/skill-store/metadata'
import { incompleteSkillPublications } from '@/lib/agent/skill-store/metadata-queries'
import { safeJoinUnder } from '@/lib/agent/skill-store/safe-path'
import {
  getScopeCacheDir,
  isSkillsStoreConfigured,
  readScopeManifest,
} from '@/lib/agent/skill-store/sync'
import { heldSkillNames } from '@/mexerica/skill-approval/gate'

import {
  exceedsSkillScanLimits,
  isSafeSkillPath,
  scanSkill,
  skillPackageDigest,
  SKILL_SCAN_POLICY,
} from './scan'

export type SkillFiles = { relPath: string; content: Buffer }[]
type Files = Map<string, Buffer>
export const SKILL_MERGE_FORMAT = 3

export function groupSkillFiles(files: SkillFiles): Map<string, Files> {
  const groups = new Map<string, Files>()

  for (const { relPath, content } of files) {
    const slash = relPath.indexOf('/')

    if (slash < 1) continue
    const name = relPath.slice(0, slash)
    let group = groups.get(name)

    if (!group) {
      group = new Map()
      groups.set(name, group)
    }
    group.set(relPath.slice(slash + 1), content)
  }

  return groups
}

const verified = new Set<string>()
const MAX_VERDICTS = 512

async function approved(scope: string, name: string, files: Files, digest: string) {
  const key = JSON.stringify([scope, name, SKILL_SCAN_POLICY, digest])

  if (verified.has(key)) return true
  const result = await scanSkill(files, { sourcePath: name })

  if (result.outcome !== 'pass' || result.digest !== digest) return false
  if (verified.size >= MAX_VERDICTS) verified.delete(verified.values().next().value!)
  verified.add(key)

  return true
}

async function readBytes(filename: string, size: number, sha256: string): Promise<Buffer> {
  const file = await fs.open(
    filename,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )

  try {
    const stat = await file.stat()

    if (!stat.isFile() || stat.size !== size) throw new Error('Skill snapshot has changed')
    const bytes = Buffer.allocUnsafe(size + 1)
    let offset = 0

    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)

      if (bytesRead === 0) break
      offset += bytesRead
    }
    const body = bytes.subarray(0, offset)

    if (offset !== size || createHash('sha256').update(body).digest('hex') !== sha256)
      throw new Error('Skill snapshot has changed')

    return body
  } finally {
    await file.close()
  }
}

/** Verifies and reads one scope; no file absent from its synced revision can be delivered. */
export async function approvedScopePackages(
  scope: string,
  stale?: ReadonlySet<string>,
): Promise<Map<string, Files>> {
  const packages = new Map<string, Files>()
  const manifest = await readScopeManifest(scope)

  if (!manifest) return packages
  const groups = Map.groupBy(Object.entries(manifest.objects), ([key]) => key.split('/')[1])
  const names = [...groups.keys()].filter((name): name is string => !!name)
  const configured = isSkillsStoreConfigured()
  const records = new Map(
    (configured ? await listSkillRecords(scope, names) : []).map((record) => [record.name, record]),
  )
  const pending = configured
    ? await incompleteSkillPublications(
        scope,
        names.filter((name) => records.get(name)?.scan === undefined),
      )
    : new Set<string>()
  const held = configured ? await heldSkillNames(scope) : new Set<string>()
  const scopeDir = getScopeCacheDir(scope)

  for (const [name, entries] of groups) {
    if (!name || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(name)) continue
    const record = records.get(name)

    if (
      (stale?.has(scope) && !record?.scan) ||
      record?.status === 'deleted' ||
      record?.archive?.archived ||
      record?.scan === null ||
      pending.has(name) ||
      held.has(name)
    )
      continue
    if (exceedsSkillScanLimits(entries.map(([, entry]) => entry.size))) continue
    const files: Files = new Map()
    const prefix = `skills/${name}/`

    try {
      for (const [key, entry] of entries) {
        if (!key.startsWith(prefix) || !isSafeSkillPath(key) || !entry.sha256)
          throw new Error('Skill snapshot is incomplete')
        files.set(
          key.slice(prefix.length),
          await readBytes(safeJoinUnder(scopeDir, key), entry.size, entry.sha256),
        )
      }
    } catch {
      continue
    }
    const digest = skillPackageDigest(files)

    if (record?.scan && record.scan.digest !== digest) continue
    if (await approved(scope, name, files, digest)) packages.set(name, files)
  }

  const latest = await readScopeManifest(scope)

  // Archive metadata can change without a new storage generation while scans are in flight.
  if (configured) {
    const delivered = await listSkillRecords(scope, [...packages.keys()])

    for (const record of delivered) if (record.archive?.archived) packages.delete(record.name)
  }

  return latest && (latest.revision ?? latest.syncedAt) === (manifest.revision ?? manifest.syncedAt)
    ? packages
    : new Map()
}

export function flattenSkillPackages(packages: ReadonlyMap<string, Files>): SkillFiles {
  return [...packages].flatMap(([name, files]) =>
    [...files].map(([file, content]) => ({ relPath: `${name}/${file}`, content })),
  )
}
