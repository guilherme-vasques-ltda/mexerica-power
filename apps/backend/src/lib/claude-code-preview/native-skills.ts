// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { config } from '@/config'
import { collectSkillFiles, getBuiltinSkillsDirectory } from '@/lib/agent/skill-store/inject'
import { syncSharedSkills } from '@/lib/agent/skill-store/merge'
import { personalSkillsScope } from '@/lib/agent/skill-store/service'
import { isSkillsStoreConfigured, syncScope } from '@/lib/agent/skill-store/sync'
import { byCodeUnit } from '@/lib/agent/sort-order'
import { AppError } from '@/lib/errors'
import { brandSkillFile } from '@/mexerica/model-brand-skills'
import {
  approvedScopePackages,
  flattenSkillPackages,
  groupSkillFiles,
} from '@/mexerica/skill-validation/delivery'
import { skillPackageDigest, SKILL_SCAN_POLICY } from '@/mexerica/skill-validation/scan'
import { offersSkillFile } from '@/mexerica/withheld-skills'

export type NativeSkillFile = {
  path: string
  contentBase64: string
  executable: boolean
}

const MAX_RUNTIME_SKILL_FILES = 2_000
const MAX_RUNTIME_SKILL_BYTES = 32 * 1024 * 1024

export function nativeSkillFiles(files: { relPath: string; content: Buffer }[]): NativeSkillFile[] {
  const selected = files.map(brandSkillFile).filter((file) => {
    const root = file.relPath.split('/', 1)[0]

    // `plan` collides with Claude Code's /plan UI command. `knowledge-base`
    // only answers where the deployment set RAG_API_KEY.
    return (
      offersSkillFile(file) &&
      root !== 'plan' &&
      (root !== 'knowledge-base' || !!config.agent.ragApiKey)
    )
  })
  const totalBytes = selected.reduce((total, file) => total + file.content.byteLength, 0)

  if (selected.length > MAX_RUNTIME_SKILL_FILES || totalBytes > MAX_RUNTIME_SKILL_BYTES) {
    throw new AppError(
      413,
      'runtime_skills_too_large',
      'Merged native skills exceed the runtime sync limit',
    )
  }

  return selected.map((file) => ({
    path: file.relPath,
    contentBase64: file.content.toString('base64'),
    executable: file.relPath.includes('/scripts/'),
  }))
}

/**
 * Runtimes rebuild this from the files on disk to tell whether a tree is still the one
 * delivered (`intact` in runtime-defaults.mjs, `nuphosSkillsTreeIntact` in
 * skills-plugin.mjs), so it covers only what they hold: anything else in it makes every
 * session reinstall every skill. A new scan policy needs no place here, because each
 * request decides again which files are approved.
 */
function revisionOf(files: NativeSkillFile[]): string {
  const hash = createHash('sha256')

  for (const file of files) {
    hash.update(file.path)
    hash.update('\0')
    hash.update(file.contentBase64)
    hash.update('\0')
  }

  return hash.digest('hex')
}

export type NativeSkillBundle = { revision: string; files: NativeSkillFile[] }

export type SkillBundle = { revision: string; read: () => Promise<NativeSkillBundle> }

function bundleOf(checked: Parameters<typeof nativeSkillFiles>[0]): SkillBundle {
  const files = nativeSkillFiles(checked).toSorted((a, b) => byCodeUnit(a.path, b.path))
  const bundle = { revision: revisionOf(files), files }

  return { revision: bundle.revision, read: () => Promise.resolve(bundle) }
}

let builtin: Promise<ReturnType<typeof groupSkillFiles>> | undefined
let recent: { fingerprint: string; bundle: SkillBundle } | undefined

function builtinPackages() {
  builtin ??= collectSkillFiles(getBuiltinSkillsDirectory())
    .then(groupSkillFiles)
    .catch((error: unknown) => {
      builtin = undefined
      throw error
    })

  return builtin
}

/**
 * The complete merged builtin/global/team skill tree for Claude Code's native
 * discovery, less the skills `nativeSkillFiles` omits.
 */
export async function nativeSkillBundle(teamId: string): Promise<SkillBundle> {
  await syncSharedSkills(teamId)
  const [global, team, core] = await Promise.all([
    approvedScopePackages('global'),
    approvedScopePackages(`teams/${teamId}`),
    builtinPackages(),
  ])
  const overlays = new Map([...global, ...team])

  for (const name of core.keys()) overlays.delete(name)
  const fingerprint = JSON.stringify([
    overlays.size ? teamId : null,
    SKILL_SCAN_POLICY,
    !!config.agent.ragApiKey,
    [...overlays]
      .sort(([a], [b]) => byCodeUnit(a, b))
      .map(([name, files]) => [name, skillPackageDigest(files)]),
  ])

  if (recent?.fingerprint === fingerprint) return recent.bundle
  const bundle = bundleOf(flattenSkillPackages(new Map([...core, ...overlays])))

  recent = { fingerprint, bundle }

  return bundle
}

/**
 * One member's personal skills in one team, on their own. The runtime installs
 * them in the conversation's directory, beside the shared team tree rather than
 * in it, so they reach only the turns that member starts.
 */
export async function personalSkillBundle(teamId: string, userId: string): Promise<SkillBundle> {
  const scope = personalSkillsScope(teamId, userId)

  if (isSkillsStoreConfigured()) {
    try {
      await syncScope(scope)
    } catch {
      // Serve the last cached revision when the store is transiently unavailable.
    }
  }

  return bundleOf(flattenSkillPackages(await approvedScopePackages(scope)))
}
