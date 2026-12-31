// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { config } from '@/config'
import { mapPool } from '@/lib/concurrency'
import { AppError } from '@/lib/errors'
import { isSafeSkillPath } from '@/mexerica/skill-validation/scan'
import { readSkillSnapshotObject } from '@/mexerica/skill-validation/store-snapshot'

import { safeJoinUnder } from './safe-path'
import { normalizeSkillScope, s3KeyToCacheRelativePath, skillScopeS3Prefix } from './scope'
import { getSkillsStore, isSkillsS3Configured } from './skills-s3'
import { watchSync } from './watch'

import type { SkillS3Object } from './skills-s3'

const MANIFEST_FILE = '.manifest.json'

type ManifestEntry = {
  etag: string
  size: number
  lastModified: string | null
  sha256?: string
}

type ScopeManifest = {
  scope: string
  syncedAt: string
  revision?: string
  objects: Record<string, ManifestEntry>
}

export type SkillSyncResult = {
  scope: string
  cacheDir: string
  downloaded: number
  deleted: number
  skipped: number
  totalBytes: number
}

export function isSkillsStoreConfigured(): boolean {
  return isSkillsS3Configured()
}

export function getSkillsCacheRoot(): string {
  return config.skillsStore.cacheDir
}

/** Local directory holding synced objects for a scope (e.g. .../cache/global). */
export function getScopeCacheDir(scope: string): string {
  const normalized = normalizeSkillScope(scope)
  const segments = normalized.split('/')

  return safeJoinUnder(getSkillsCacheRoot(), path.join(...segments))
}

function manifestPath(scopeDir: string): string {
  return safeJoinUnder(scopeDir, MANIFEST_FILE)
}

export async function readScopeManifest(scope: string): Promise<ScopeManifest | null> {
  const normalized = normalizeSkillScope(scope)
  const scopeDir = getScopeCacheDir(normalized)

  return readManifest(scopeDir, normalized)
}

/** Revision token for merge cache invalidation; null when scope was never synced. */
export async function getScopeSyncRevision(scope: string): Promise<string | null> {
  const manifest = await readScopeManifest(scope)

  return manifest?.revision ?? manifest?.syncedAt ?? null
}

async function readManifest(scopeDir: string, scope: string): Promise<ScopeManifest | null> {
  try {
    const raw = await fs.readFile(manifestPath(scopeDir), 'utf8')
    const parsed = JSON.parse(raw) as ScopeManifest

    if (parsed.scope !== scope || !parsed.objects || typeof parsed.objects !== 'object') {
      return null
    }

    return parsed
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    if (err instanceof SyntaxError) return null
    throw err
  }
}

async function writeManifest(scopeDir: string, manifest: ScopeManifest): Promise<void> {
  await fs.mkdir(scopeDir, { recursive: true })
  const tmp = safeJoinUnder(scopeDir, `${MANIFEST_FILE}.tmp`)
  const dest = manifestPath(scopeDir)

  await fs.writeFile(tmp, JSON.stringify(manifest, null, 2), 'utf8')
  await fs.rename(tmp, dest)
}

function needsDownload(
  relPath: string,
  obj: SkillS3Object,
  previous: ScopeManifest | null,
): boolean {
  const prior = previous?.objects[relPath]

  if (!prior) return true

  return !prior.sha256 || prior.etag !== obj.etag || prior.size !== obj.size
}

/** Remove cached skill directories that are completely empty (ghost dirs left after S3 delete). */
async function isEmptyDirTree(dir: string): Promise<boolean> {
  let entries: import('node:fs').Dirent[]

  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw err
  }
  for (const entry of entries) {
    const child = path.join(dir, entry.name)

    if (entry.isFile()) return false
    if (entry.isDirectory() && !(await isEmptyDirTree(child))) return false
  }

  return true
}

export async function pruneInvalidCachedSkillDirs(scopeDir: string): Promise<number> {
  const skillsRoot = safeJoinUnder(scopeDir, 'skills')
  let entries: import('node:fs').Dirent[]

  try {
    entries = await fs.readdir(skillsRoot, { withFileTypes: true })
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 0
    throw err
  }

  let pruned = 0

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const skillDir = safeJoinUnder(skillsRoot, entry.name)

    if (!(await isEmptyDirTree(skillDir))) continue
    await fs.rm(skillDir, { recursive: true, force: true })
    pruned += 1
  }

  return pruned
}

/** How many skill objects a sync fetches at once. One at a time, a cold cache took 15–30s. */
const DOWNLOAD_CONCURRENCY = 16

/** A sync still running after this is logged as slow. */
const SLOW_SYNC_MS = 3_000

/** One sync per scope at a time: concurrent requests on a cold pod share it. */
const syncing = new Map<string, Promise<SkillSyncResult>>()

export async function syncScope(scope: string): Promise<SkillSyncResult> {
  if (!isSkillsStoreConfigured()) {
    throw new AppError(
      503,
      'skills_store_unconfigured',
      'Skills store is not configured on this server',
    )
  }

  const normalized = normalizeSkillScope(scope)
  let running = syncing.get(normalized)

  if (!running) {
    running = watchSync(normalized, SLOW_SYNC_MS, (signal) => runSync(normalized, signal)).finally(
      () => syncing.delete(normalized),
    )
    syncing.set(normalized, running)
  }

  return running
}

async function runSync(normalized: string, signal: AbortSignal): Promise<SkillSyncResult> {
  const scopeDir = getScopeCacheDir(normalized)
  const s3 = getSkillsStore({ scope: normalized })
  const prefix = skillScopeS3Prefix(normalized)

  const remoteObjects = await s3.listUnderPrefix(prefix, signal)
  const previous = await readManifest(scopeDir, normalized)

  let downloaded = 0
  let skipped = 0
  let totalBytes = 0
  const nextObjects: Record<string, ManifestEntry> = {}

  const toFetch: { obj: SkillS3Object; relPath: string }[] = []

  for (const obj of remoteObjects) {
    const relPath = s3KeyToCacheRelativePath(normalized, obj.key)

    nextObjects[relPath] = {
      etag: obj.etag,
      size: obj.size,
      lastModified: obj.lastModified?.toISOString() ?? null,
    }

    if (!isSafeSkillPath(relPath)) continue
    if (!needsDownload(relPath, obj, previous)) {
      nextObjects[relPath]!.sha256 = previous?.objects[relPath]?.sha256
      skipped += 1
      totalBytes += obj.size
      continue
    }
    toFetch.push({ obj, relPath })
  }

  // Nothing is written until every changed file is here, so a request answered meanwhile reads
  // the previous version whole.
  const fetched: { relPath: string; body: Buffer }[] = []

  await mapPool(toFetch, DOWNLOAD_CONCURRENCY, async ({ obj, relPath }) => {
    const body = await readSkillSnapshotObject(obj, (key, options) =>
      s3.getObjectBody(key, options && { ...options, signal }),
    )

    fetched.push({ relPath, body })
  })

  for (const { relPath, body } of fetched) {
    const dest = safeJoinUnder(scopeDir, relPath)

    await fs.mkdir(path.dirname(dest), { recursive: true })
    const tmp = safeJoinUnder(scopeDir, `.object-${randomUUID()}.tmp`)

    try {
      await fs.writeFile(tmp, body)
      await fs.rename(tmp, dest)
    } finally {
      await fs.rm(tmp, { force: true })
    }
    nextObjects[relPath]!.sha256 = createHash('sha256').update(body).digest('hex')
    downloaded += 1
    totalBytes += body.byteLength
  }

  let deleted = 0

  if (previous) {
    for (const relPath of Object.keys(previous.objects)) {
      if (Object.hasOwn(nextObjects, relPath) || !isSafeSkillPath(relPath)) continue
      const stale = safeJoinUnder(scopeDir, relPath)

      try {
        await fs.unlink(stale)
        deleted += 1
      } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      }
    }
  }

  const pruned = await pruneInvalidCachedSkillDirs(scopeDir)

  const unchanged =
    previous &&
    downloaded === 0 &&
    deleted === 0 &&
    pruned === 0 &&
    Object.keys(previous.objects).length === Object.keys(nextObjects).length &&
    Object.entries(nextObjects).every(([key, value]) => previous.objects[key]?.etag === value.etag)

  if (!unchanged) {
    await writeManifest(scopeDir, {
      scope: normalized,
      syncedAt: new Date().toISOString(),
      revision: randomUUID(),
      objects: nextObjects,
    })
  }

  return {
    scope: normalized,
    cacheDir: scopeDir,
    downloaded,
    deleted: deleted + pruned,
    skipped,
    totalBytes,
  }
}
