// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { refreshSkills } from '@/mexerica/skill-validation/refresh'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { byCodeUnit } from '@/lib/agent/sort-order'
import {
  approvedScopePackages,
  groupSkillFiles,
  SKILL_MERGE_FORMAT,
} from '@/mexerica/skill-validation/delivery'
import { skillPackageDigest, SKILL_SCAN_POLICY } from '@/mexerica/skill-validation/scan'

import { collectSkillFiles, getBuiltinSkillsDirectory } from './inject'
import { safeJoinUnder } from './safe-path'
import { getScopeSyncRevision, getSkillsCacheRoot } from './sync'

const FINGERPRINT_FILE = '.merge-fingerprint'

export type MergedSkillsResult = {
  directory: string
  skillNames: string[]
  rebuilt: boolean
  layers: {
    builtinSkills: number
    globalSkills: number
    teamSkills: number
  }
}

type MergeFingerprint = {
  version: typeof SKILL_MERGE_FORMAT
  policy: number
  packages: [string, string][]
  global: string | null
  team: string | null
}

function mergedRoot(): string {
  return safeJoinUnder(getSkillsCacheRoot(), '.merged')
}

function mergeOutputRoot(teamId: string | null | undefined): string {
  return safeJoinUnder(mergedRoot(), teamId ? `team-${teamId}` : 'solo')
}

// Each tree lives in a directory named after its inputs and is never written once
// published, so a request can read it while another builds the next one.
function mergeOutputDir(teamId: string | null | undefined, fingerprint: string): string {
  const name = createHash('sha256').update(fingerprint).digest('hex').slice(0, 16)

  return safeJoinUnder(mergeOutputRoot(teamId), name)
}

function fingerprintPath(outDir: string): string {
  return safeJoinUnder(outDir, FINGERPRINT_FILE)
}

async function readStoredFingerprint(outDir: string): Promise<string | null> {
  try {
    return (await fs.readFile(fingerprintPath(outDir), 'utf8')).trim() || null
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

// Builtin skills ship inside the image and never change while it runs, so one
// read per process is enough.
let builtin: Promise<[string, string][]> | undefined

function builtinRevision(): Promise<[string, string][]> {
  builtin ??= hashBuiltinSkills().catch((err: unknown) => {
    builtin = undefined
    throw err
  })

  return builtin
}

async function hashBuiltinSkills(): Promise<[string, string][]> {
  const files = await collectSkillFiles(getBuiltinSkillsDirectory())

  return [...groupSkillFiles(files)].map(([name, files]) => [name, skillPackageDigest(files)])
}

/**
 * What the tree `resolveSkillsDirectory` returned was built from; changes whenever the
 * tree does. Cheap: no skill file is read. Empty for the builtin tree, which never changes.
 */
async function copySkillTree(
  srcSkillDir: string,
  destRoot: string,
  skillName: string,
): Promise<void> {
  const dest = safeJoinUnder(destRoot, skillName)

  await fs.rm(dest, { recursive: true, force: true })
  await fs.cp(srcSkillDir, dest, { recursive: true })
}

async function overlayScopeSkills(
  destRoot: string,
  packages: Map<string, Map<string, Buffer>>,
): Promise<void> {
  for (const [name, files] of packages) {
    for (const [relPath, content] of files) {
      const file = safeJoinUnder(destRoot, `${name}/${relPath}`)

      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.writeFile(file, content)
    }
  }
}

async function treeSkillNames(dir: string): Promise<string[]> {
  return (await fs.readdir(dir, { withFileTypes: true }))
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort(byCodeUnit)
}

async function materializeMergeTree(
  outDir: string,
  builtinNames: string[],
  packages: Map<string, Map<string, Buffer>>,
): Promise<void> {
  for (const name of builtinNames) {
    const src = safeJoinUnder(getBuiltinSkillsDirectory(), name)

    await copySkillTree(src, outDir, name)
  }

  await overlayScopeSkills(outDir, packages)
}

/**
 * Merge builtin + global + team cached skills into one directory suitable for
 * createSkillTool and sandbox injection. Builtin names are reserved; custom
 * skills retain team > global precedence.
 */
export async function materializeMergedSkillsDir(
  teamId?: string | null,
  stale: ReadonlySet<string> = new Set(),
): Promise<MergedSkillsResult> {
  const core = await builtinRevision()
  const teamScope = teamId ? `teams/${teamId}` : null
  const global = await approvedScopePackages('global', stale)
  const team = teamScope
    ? await approvedScopePackages(teamScope, stale)
    : new Map<string, Map<string, Buffer>>()
  const builtinNames = core.map(([name]) => name)

  for (const name of builtinNames) {
    global.delete(name)
    team.delete(name)
  }
  const packages = new Map([...global, ...team])
  const inputs: MergeFingerprint = {
    version: SKILL_MERGE_FORMAT,
    policy: SKILL_SCAN_POLICY,
    packages: [
      ...core,
      ...[...packages].map(([name, files]): [string, string] => [name, skillPackageDigest(files)]),
    ].sort(([a], [b]) => byCodeUnit(a, b)),
    global: await getScopeSyncRevision('global'),
    team: teamScope ? await getScopeSyncRevision(teamScope) : null,
  }
  const fingerprint = JSON.stringify(inputs)
  const outDir = mergeOutputDir(teamId, fingerprint)
  const stored = await readStoredFingerprint(outDir)

  if (stored === fingerprint) {
    const layers = { builtinSkills: 0, globalSkills: 0, teamSkills: 0 }
    const now = new Date()

    // The grace period counts from the last time a tree was handed out, not from its build.
    await fs.utimes(outDir, now, now)

    return { directory: outDir, skillNames: await treeSkillNames(outDir), rebuilt: false, layers }
  }

  // Build beside the published trees and move the finished tree into place in one rename,
  // so concurrent builds never share files and no reader sees a half-copied tree.
  await fs.mkdir(mergedRoot(), { recursive: true })
  const tmp = await fs.mkdtemp(path.join(mergedRoot(), '.build-'))

  try {
    await materializeMergeTree(tmp, builtinNames, packages)

    await fs.writeFile(fingerprintPath(tmp), fingerprint, 'utf8')
    // A tree whose recorded inputs don't match its name was tampered with; replace it.
    if (stored !== null) await fs.rm(outDir, { recursive: true, force: true })
    await fs.mkdir(mergeOutputRoot(teamId), { recursive: true })
    // Fails when another request published the same inputs first; its tree is identical.
    await fs.rename(tmp, outDir).catch(async (err: unknown) => {
      if ((await readStoredFingerprint(outDir)) !== fingerprint) throw err
    })
    await removeOtherTrees(teamId, outDir)

    return {
      directory: outDir,
      skillNames: await treeSkillNames(outDir),
      rebuilt: true,
      layers: { builtinSkills: core.length, globalSkills: global.size, teamSkills: team.size },
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
}

const REPLACED_TREE_GRACE_MS = 10 * 60_000 // lets readers of a replaced tree finish

async function removeOtherTrees(teamId: string | null | undefined, keep: string): Promise<void> {
  const root = mergeOutputRoot(teamId)
  const cutoff = Date.now() - REPLACED_TREE_GRACE_MS

  for (const name of await fs.readdir(root)) {
    const dir = safeJoinUnder(root, name)
    const stat = dir === keep ? null : await fs.stat(dir).catch(() => null)

    if (stat && stat.mtimeMs < cutoff) await fs.rm(dir, { recursive: true, force: true })
  }
}

export function syncSharedSkills(teamId?: string | null, waitMs?: number) {
  return refreshSkills(['global', ...(teamId ? [`teams/${teamId}`] : [])], waitMs)
}

export async function resolveSkillsDirectory(teamId?: string | null): Promise<string> {
  const stale = await syncSharedSkills(teamId)
  const globalRevision = await getScopeSyncRevision('global')
  const teamRevision = teamId ? await getScopeSyncRevision(`teams/${teamId}`) : null

  if (!globalRevision && !teamRevision) {
    return getBuiltinSkillsDirectory()
  }
  const merged = await materializeMergedSkillsDir(teamId, stale)

  return merged.skillNames.length === (await builtinRevision()).length
    ? getBuiltinSkillsDirectory()
    : merged.directory
}
