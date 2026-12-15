// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { config } from '@/config'
import {
  collectApprovedSkillFiles,
  getBuiltinSkillsDirectory,
} from '@/lib/agent/skill-store/inject'
import { resolveSkillsDirectory } from '@/lib/agent/skill-store/merge'
import { personalSkillsScope } from '@/lib/agent/skill-store/service'
import { isSkillsStoreConfigured, syncScope } from '@/lib/agent/skill-store/sync'
import { byCodeUnit } from '@/lib/agent/sort-order'
import { AppError } from '@/lib/errors'
import { brandSkillFile } from '@/mexerica/model-brand-skills'
import { approvedScopePackages, flattenSkillPackages } from '@/mexerica/skill-validation/delivery'
import { SKILL_SCAN_POLICY } from '@/mexerica/skill-validation/scan'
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

function revisionOf(files: NativeSkillFile[]): string {
  const hash = createHash('sha256')

  hash.update(`${SKILL_SCAN_POLICY}\0`)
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

let builtinBundle: Promise<SkillBundle> | undefined

/**
 * The complete merged builtin/global/team skill tree for Claude Code's native
 * discovery, less the skills `nativeSkillFiles` omits.
 */
export async function nativeSkillBundle(teamId: string): Promise<SkillBundle> {
  const directory = await resolveSkillsDirectory(teamId)

  if (directory === getBuiltinSkillsDirectory()) {
    builtinBundle ??= collectApprovedSkillFiles(directory)
      .then(bundleOf)
      .catch((error: unknown) => {
        builtinBundle = undefined
        throw error
      })

    return builtinBundle
  }

  return bundleOf(await collectApprovedSkillFiles(directory))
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
