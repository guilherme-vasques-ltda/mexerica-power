// Which closed repositories a page depends on, and the part of the book an AI request may see: what
// comes from a closed repository never shares a request with a page that does not come from it.
import { filterBook } from './access'
import { isItem, sourceKey } from './schema'

import type { WikiBook, WikiPage, WikiSource } from './schema'

/** Repositories of the project not everyone can read, in lower case. */
export type ClosedRepos = ReadonlySet<string>

/** The closed repositories behind `sources`, as one comparable value; empty when there is none. */
export const signatureOf = (sources: readonly WikiSource[], closed: ClosedRepos): string =>
  [
    ...new Set(
      sources.flatMap((source) =>
        source.kind === 'repo' && closed.has(source.repo.toLowerCase())
          ? [source.repo.toLowerCase()]
          : [],
      ),
    ),
  ]
    .sort((a, b) => a.localeCompare(b))
    .join('|')

/** The book as a request of that signature may see it, hidden titles and links gone. */
export function bookFor(book: WikiBook, signature: string, closed: ClosedRepos): WikiBook {
  const allowed = new Set(signature.split('|'))

  return filterBook(book, (sources) =>
    sources.every(
      (source) =>
        source.kind !== 'repo' ||
        !closed.has(source.repo.toLowerCase()) ||
        allowed.has(source.repo.toLowerCase()),
    ),
  )
}

/**
 * The pages by title. One that comes from a note, deliverable or Work keeps its title out of every
 * request that does not carry them too, so nothing else in the book can repeat it.
 */
export function bookIndex(pages: readonly WikiPage[], carried: readonly WikiSource[]) {
  const known = new Set(carried.map(sourceKey))
  const told = (page: WikiPage) =>
    page.sources.every((source) => !isItem(source) || known.has(sourceKey(source)))

  return pages.map(
    (page) =>
      `${page.id} < ${page.parent ?? '-'} | ${told(page) ? page.title : '(about a decision, note, document or finished work)'}`,
  )
}

/** Pages in groups of up to `size` that come from exactly the same closed repositories. */
export function groupPages(pages: readonly WikiPage[], closed: ClosedRepos, size: number) {
  const groups: { signature: string; pages: WikiPage[] }[] = []

  for (const page of pages) {
    const signature = signatureOf(page.sources, closed)
    const group = groups.find((row) => row.signature === signature && row.pages.length < size)

    if (group) group.pages.push(page)
    else groups.push({ signature, pages: [page] })
  }

  return groups
}
