// Skill packs (MEXERICA_SKILL_PACKS): a short list of official sources we keep.
// Nothing from a pack ships with the app; it is downloaded from the source when
// a person installs it, at the commit they reviewed.
import { AppError } from '@/lib/errors'

export type SkillPackSource = {
  /** Stable id used in routes and by the apps. */
  id: string
  /** Only github.com sources are accepted; the archive comes from GitHub's codeload. */
  host: 'github.com'
  owner: string
  repo: string
  title: string
  publisher: string
  description: { en: string; 'pt-BR': string }
  homepage: string
  /** The license we checked; `marker` must still appear in the source's LICENSE file. */
  license: { spdx: string; marker: string }
  /** Bytes of regular files in the whole repository archive. */
  maxBytes: number
}

export const SKILL_PACK_SOURCES: readonly SkillPackSource[] = [
  {
    id: 'mattpocock-skills',
    host: 'github.com',
    owner: 'mattpocock',
    repo: 'skills',
    title: 'Matt Pocock skills',
    publisher: 'Matt Pocock',
    description: {
      en: 'Engineering and productivity skills for coding agents: planning, specs, TDD, code review, debugging and more.',
      'pt-BR':
        'Skills de engenharia e produtividade para agentes de código: planejamento, especificação, TDD, revisão de código, depuração e mais.',
    },
    homepage: 'https://github.com/mattpocock/skills',
    license: { spdx: 'MIT', marker: 'Permission is hereby granted, free of charge' },
    maxBytes: 5_000_000,
  },
  {
    id: 'cinetic',
    host: 'github.com',
    owner: 'Leonxlnx',
    repo: 'cinetic',
    title: 'Cinetic',
    publisher: 'Leonxlnx',
    description: {
      en: 'Motion design for Bots: launch films, product demos and explainer videos rendered from code. Start with Cinetic Studio (Python and FFmpeg). The older cinetic kit uses Remotion, which has its own license.',
      'pt-BR':
        'Motion design para Bots: vídeos de lançamento, demonstrações de produto e vídeos explicativos feitos a partir de código. Comece pelo Cinetic Studio (Python e FFmpeg). O kit antigo cinetic usa o Remotion, que tem licença própria.',
    },
    homepage: 'https://github.com/Leonxlnx/cinetic',
    license: { spdx: 'MIT', marker: 'Permission is hereby granted, free of charge' },
    maxBytes: 15_000_000,
  },
]

export const packRepo = (pack: SkillPackSource) => `${pack.owner}/${pack.repo}`

/**
 * A skill this pack installed: the pack routes recorded it, and its origin still
 * sits on that commit of the source's default branch. One added on the Skills
 * page, at any branch, tag or commit, stays with the plain GitHub install.
 */
export const fromPack = (
  origin: { repo: string; ref: string | null; packId?: string },
  pack: SkillPackSource,
) => origin.packId === pack.id && origin.repo === packRepo(pack) && origin.ref === null

export function skillPackSource(
  id: string,
  sources: readonly SkillPackSource[] = SKILL_PACK_SOURCES,
): SkillPackSource {
  const pack = sources.find((source) => source.id === id)

  if (!pack) throw new AppError(404, 'skill_pack_not_found', 'No skill pack with this id')

  return pack
}
