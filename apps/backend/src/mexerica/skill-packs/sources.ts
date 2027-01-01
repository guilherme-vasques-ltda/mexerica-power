// Skill packs (MEXERICA_SKILL_PACKS): a short list of official sources we keep.
// Nothing from a pack ships with the app; it is downloaded from the source when
// a person installs it, at the commit they reviewed.
import { AppError } from '@/lib/errors'

import { videoEditing } from './video/adapt'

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
  /**
   * The one commit offered, when we choose the version instead of the source: moving it is a
   * change here, never an update on its own. Installed skills see a change in `adapt` only
   * together with a new commit.
   */
  commit?: string
  /** What is installed in place of the downloaded files. */
  adapt?: (files: Map<string, Uint8Array>) => Map<string, Uint8Array>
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
  {
    id: 'video-editing',
    host: 'github.com',
    owner: 'kajisho5',
    repo: 'ffmpeg-skill',
    title: 'Video editing',
    publisher: 'kajisho5',
    description: {
      en: 'Your Agent edits videos on your computer: cuts pauses, makes them vertical, adds captions, picks the best moments and joins clips. Use it with your own videos or ones from people you trust. What is said becomes text that the AI you use reads. Installs nothing by hand: with your approval, it downloads what is missing, up to about 410 MB.',
      'pt-BR':
        'Seu Agente edita vídeos no seu computador: tira pausas, põe em pé, legenda, escolhe os melhores trechos e junta gravações. Use com vídeos seus ou de quem você confia. O que é falado vira texto, lido pela IA que você usa. Você não instala nada à mão: com a sua aprovação, ela baixa o que faltar, até cerca de 410 MB.',
    },
    homepage: 'https://github.com/kajisho5/ffmpeg-skill',
    license: { spdx: 'MIT', marker: 'Permission is hereby granted, free of charge' },
    maxBytes: 1_000_000,
    // The author's `plugin` branch at 5.6.11, the version video/run.mjs downloads.
    commit: '0fddd6f656a528e02b50e4f3dde79783a1a3572a',
    adapt: videoEditing,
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
