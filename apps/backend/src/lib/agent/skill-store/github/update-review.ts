import { createHash } from 'node:crypto'

import { skillObjectKey } from '@/lib/agent/skill-store/scope'
import { skillObjectKeyForName, skillPackageEtags } from '@/lib/agent/skill-store/service'
import { requireSkillsStore } from '@/lib/agent/skill-store/service/shared'
import { byCodeUnit } from '@/lib/agent/sort-order'
import { sameSkillEtags, skillSnapshotChanged } from '@/mexerica/skill-validation/store-snapshot'

import { discoverSkills } from './discover'
import { safePreviewLabels } from './install'
import { skillContentHash } from './origin'
import { parseGithubSource } from './source'
import { updateImpact } from './update-impact'

import type { fetchRepoArchive } from './install'
import type { SkillOrigin } from './origin'
import type { SkillsS3Client } from '@/lib/agent/skill-store/skills-s3'
import type { Inspected } from './update-inspect'

const MAX_INSTRUCTION_BYTES = 16_000
const MAX_INSTRUCTION_LINES = 300

export type InstructionComparison = {
  current: string
  incoming: string
  /** Verified common source, if that archive is still available. */
  original: string | null
}

/** Confirmation identifies just the files, source and versions this review read. It stores no text. */
export async function reviewKey({ report, origin, current }: Inspected) {
  const impact = await updateImpact(origin.scope, origin.name)
  const files = Object.entries(current).sort(([a], [b]) => byCodeUnit(a, b))
  const snapshot = [
    origin.scope,
    origin.name,
    origin.repo,
    origin.ref,
    origin.path,
    origin.commitSha,
    origin.installedAt,
    origin.contentHash,
    report.latestCommit,
    files,
    impact,
  ]

  return {
    key: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),
    impact: impact.kind,
  }
}

async function previewText(bytes: Uint8Array | undefined): Promise<string | null> {
  if (!bytes || bytes.byteLength > MAX_INSTRUCTION_BYTES) return null
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)

    return text.includes('\0') ||
      text.split('\n', MAX_INSTRUCTION_LINES + 1).length > MAX_INSTRUCTION_LINES ||
      !(await safePreviewLabels([text]))
      ? null
      : text
  } catch {
    return null
  }
}

async function readOriginal(origin: SkillOrigin, download: typeof fetchRepoArchive) {
  try {
    const archive = await download(parseGithubSource(origin.repo), origin.commitSha)

    if (archive.commitSha !== origin.commitSha) return null
    const folder = discoverSkills(archive.files, origin.path || null).find(
      (skill) => skill.path === origin.path,
    )

    // Linking an already customized skill can record local files as the starting point.
    // The old GitHub commit is a usable common source only if its content matches that point.
    return folder && skillContentHash(folder.files) === origin.contentHash
      ? await previewText(folder.files.get('SKILL.md'))
      : null
  } catch {
    return null
  }
}

const readFromStore = async (
  scope: string,
  key: string,
  options: Parameters<SkillsS3Client['getObjectBody']>[1],
) => requireSkillsStore(scope).getObjectBody(key, options)

export async function compareInstructions(
  { origin, upstream, current, report }: Inspected,
  download: typeof fetchRepoArchive,
  read = readFromStore,
): Promise<InstructionComparison | null> {
  const key = skillObjectKeyForName(origin.name, 'SKILL.md')
  const etag = current[key]
  const [stored, incoming, original] = await Promise.all([
    etag
      ? read(origin.scope, skillObjectKey(origin.scope, key), {
          ifMatch: etag,
          maxBytes: MAX_INSTRUCTION_BYTES,
        }).then(previewText, () => null)
      : null,
    previewText(upstream?.files.get('SKILL.md')),
    report.edited ? readOriginal(origin, download) : null,
  ])

  if (!sameSkillEtags(current, await skillPackageEtags(origin.scope, origin.name)))
    throw skillSnapshotChanged()

  return stored !== null && incoming !== null ? { current: stored, incoming, original } : null
}
