// Repositories hidden from a person only because they have not linked a GitHub account yet. Only
// repository names already visible on the project leave here, never a page or block.
import { wikiEyes } from './access'
import { hasGithubAccount, repoAccessDetail } from './github'
import { sourcesOf } from './schema'

import type { ProjectDoc } from '../schema'
import type { WikiBook } from './schema'

export async function closedRepos(
  project: ProjectDoc,
  viewerId: string,
  book: WikiBook,
  shown: WikiBook,
): Promise<string[]> {
  const hidden = book.pages.length > shown.pages.length || book.blocks.length > shown.blocks.length

  if (!hidden || (await hasGithubAccount(viewerId))) return []
  const details = await Promise.all(
    project.repos.map(async ({ fullName }) => ({
      fullName,
      ...(await repoAccessDetail(project.teamId, fullName, viewerId)),
    })),
  )

  if (details.some((repo) => !repo.known)) return []
  const closed = details.filter((repo) => !repo.visible).map((repo) => repo.fullName)
  const linked = (await wikiEyes(project, viewerId, sourcesOf(book), new Set(closed))).book(book)
  const already = new Set([...shown.pages, ...shown.blocks].map((row) => row.id))
  const missing = new Set(
    [...linked.pages, ...linked.blocks]
      .filter((row) => !already.has(row.id))
      .flatMap((row) => row.sources)
      .flatMap((source) => (source.kind === 'repo' ? [source.repo.toLowerCase()] : [])),
  )

  return closed.filter((fullName) => missing.has(fullName.toLowerCase()))
}
