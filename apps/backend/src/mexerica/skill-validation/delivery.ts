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
import { logEvent } from '@/lib/observability'
import { recordFindings, scopeAlerts } from '@/mexerica/skill-alerts/store'
import { heldSkillNames } from '@/mexerica/skill-approval/gate'

import {
  exceedsSkillScanLimits,
  isSafeSkillPath,
  scanSkill,
  skillPackageDigest,
  SKILL_SCAN_POLICY,
} from './scan'

import type { ScanFailure } from './scan'
import type { SkillRecord } from '@/lib/agent/skill-store/metadata'
import type { SkillFinding } from '@/mexerica/skill-alerts/store'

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

type Reason = ScanFailure['reason']

const verdicts = new Map<string, Reason | null>()
const MAX_VERDICTS = 512

/** Why the check does not pass these files, or null when it does. */
async function refusal(scope: string, name: string, files: Files, digest: string) {
  const key = JSON.stringify([scope, name, SKILL_SCAN_POLICY, digest])
  const known = verdicts.get(key)

  if (known !== undefined) return known
  const result = await scanSkill(files, { sourcePath: name })
  const reason = result.outcome === 'pass' ? null : result.reason

  // Out of time is about this moment, not about the skill.
  if (reason === 'limit') return reason
  if (verdicts.size >= MAX_VERDICTS) verdicts.delete(verdicts.keys().next().value!)
  verdicts.set(key, reason)

  return reason
}

const HARMFUL: ReadonlySet<Reason> = new Set(['credential_transfer', 'hidden_instruction'])
/** Rules newer than the records that say which files passed. */
const NEWER_THAN_RECORDS: ReadonlySet<Reason> = new Set(['vector_image'])

export type InstalledOutcome = 'deliver' | 'ask' | 'stop' | 'refuse'

/**
 * What a rule does to a skill already installed. One that passed when it was saved keeps
 * reaching Agents and the person is asked; only a harmful one stops by itself, and is told too.
 */
export function installedOutcome(
  reason: Reason | null,
  record: Pick<SkillRecord, 'scan'> | undefined,
): InstalledOutcome {
  if (!reason) return 'deliver'
  if (HARMFUL.has(reason)) return 'stop'
  // The record was compared with these files, so it says that they passed.
  if (!record?.scan) return NEWER_THAN_RECORDS.has(reason) ? 'ask' : 'refuse'

  return reason === 'limit' ? 'deliver' : 'ask'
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
  const alerts = configured ? await scopeAlerts(scope) : []
  const found: SkillFinding[] = []
  const passed = new Set<string>()
  const scopeDir = getScopeCacheDir(scope)

  for (const [name, entries] of groups) {
    if (!name || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(name)) continue
    const record = records.get(name)

    if (
      (stale?.has(scope) && !record?.scan) ||
      record?.status === 'deleted' ||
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
    const reason = await refusal(scope, name, files, digest)
    const outcome = installedOutcome(reason, record)

    if (reason && (outcome === 'ask' || outcome === 'stop'))
      found.push({ name, digest, reason, stopped: outcome === 'stop' })
    if (!reason) passed.add(name)
    if (outcome === 'stop' || outcome === 'refuse') continue
    const known = alerts.find((alert) => alert.name === name && alert.digest === digest)

    // A check that ran out of time changes nothing already found or decided.
    if (reason && (known?.decision === 'stop' || (reason === 'limit' && known?.stopped))) continue
    packages.set(name, files)
  }

  const latest = await readScopeManifest(scope)

  if (!latest || (latest.revision ?? latest.syncedAt) !== (manifest.revision ?? manifest.syncedAt))
    return new Map()
  if (configured) {
    await recordFindings(
      scope,
      alerts,
      found,
      (name) => !groups.has(name) || passed.has(name),
    ).catch((error: unknown) => {
      logEvent('error', 'skills.alerts.not_saved', { error: String(error) })
    })
  }

  return packages
}

export function flattenSkillPackages(packages: ReadonlyMap<string, Files>): SkillFiles {
  return [...packages].flatMap(([name, files]) =>
    [...files].map(([file, content]) => ({ relPath: `${name}/${file}`, content })),
  )
}
