// On its own, so the watch can read a pack without importing the packs that import it.
import { parseGithubSource } from '@/lib/agent/skill-store/github/source'

import { packRepo } from './sources'

import type { SkillPackSource } from './sources'
import type { fetchRepoArchive } from '@/lib/agent/skill-store/github/install'

export type Download = typeof fetchRepoArchive
export type Archive = Awaited<ReturnType<Download>>

/** The pack's files at `ref`, or at the commit we chose; null past its size limit. */
export async function packArchive(
  pack: SkillPackSource,
  ref: string | null,
  download: Download,
): Promise<Archive | null> {
  const archive = await download(parseGithubSource(packRepo(pack)), pack.commit ?? ref)
  const bytes = [...archive.files.values()].reduce((sum, data) => sum + data.byteLength, 0)

  if (bytes > pack.maxBytes) return null

  return pack.adapt ? { ...archive, files: pack.adapt(archive.files) } : archive
}
