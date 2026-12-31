// A person's edit of a block: change its text, or accept or dismiss the suggestion an update left.
// Editing hands the block to that person, so automatic updates never overwrite it again.
import { AppError } from '@/lib/errors'

import { visibleWiki } from './access'
import { carriesSecret } from './ai-parse'
import { blockView } from './present'
import { saveBook } from './save'
import { WIKI_LIMITS, mergeSources } from './schema'
import { projectFor, savedOr, stillThere, wikiServiceDeps } from './service-access'
import { getWiki } from './store'

import type { ProjectActor } from '../service'
import type { WikiBlockPatch } from './inputs'
import type { WikiBlock } from './schema'
import type { WikiServiceDeps } from './service-access'

export async function patchWikiBlock(
  actor: ProjectActor,
  projectId: string,
  blockId: string,
  input: WikiBlockPatch,
  deps: WikiServiceDeps = wikiServiceDeps,
) {
  const project = await projectFor(actor, projectId, deps, true)
  const wiki = await getWiki(actor.teamId, projectId)
  const seen = wiki && (await visibleWiki(project, actor.userId, wiki))

  const read = seen?.blocks.find((block) => block.id === blockId)

  if (!read) throw new AppError(404, 'project_wiki_block_not_found', 'Block not found')
  if ('text' in input && (await carriesSecret(input.text)))
    throw new AppError(400, 'invalid_project_wiki', 'Remove credentials from the Wiki')
  const edited = ({ outdated, ...block }: WikiBlock): WikiBlock => {
    if ('text' in input) return { ...block, text: input.text, by: actor.userId }
    // Only the suggestion this person was shown: another may have come, or be from what they cannot see.
    if (!outdated || outdated.at.getTime() !== read.outdated?.at.getTime())
      throw new AppError(400, 'project_wiki_no_suggestion', 'This block has no suggestion')
    if (input.suggestion === 'accept' && !outdated.suggestion)
      throw new AppError(400, 'project_wiki_no_suggestion', 'This block has no suggestion')
    if (input.suggestion !== 'accept') return block

    return {
      ...block,
      text: outdated.suggestion!,
      sources: mergeSources([...block.sources, ...outdated.sources], WIKI_LIMITS.blockPaths),
    }
  }
  const saved = savedOr(
    await saveBook({
      teamId: actor.teamId,
      projectId,
      now: deps.now(),
      when: { revision: input.expectedRevision },
      author: actor.userId,
      reasons: ['manual'],
      apply: (current) => ({
        pages: current.pages,
        blocks: current.blocks.map((block) => (block.id === blockId ? edited(block) : block)),
      }),
    }),
  )
  const shown = await visibleWiki(project, actor.userId, saved)

  await stillThere(actor, project, deps)

  return {
    revision: saved.revision,
    block: blockView(shown.blocks.find((block) => block.id === blockId)!),
  }
}
