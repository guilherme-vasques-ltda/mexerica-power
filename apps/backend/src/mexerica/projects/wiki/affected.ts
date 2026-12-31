// Which pages a change touches, and what changed that no page is about yet.
import { WIKI_LIMITS, sourceKey } from './schema'
import { ownersOf } from './update-filter'

import type { RepoChange } from './changes'
import type { WikiItem } from './items'
import type { ChangedFile } from './repo-files'
import type { WikiRun } from './run'
import type { WikiDoc, WikiPage } from './schema'

/** A page to review, with the commit of each repository it has to be compared from. */
export type Affected = { page: WikiPage; score: number; late: boolean; from: Map<string, string> }
/** What each page is written from, its own sources and those of its blocks. */
export type Cited = ReadonlyMap<string, ReadonlySet<string>>

export const citedBy = (wiki: WikiDoc): Cited =>
  new Map(
    wiki.pages.map((page) => [
      page.id,
      new Set(
        [page, ...wiki.blocks.filter((block) => block.page === page.id)].flatMap((row) =>
          row.sources.map(sourceKey),
        ),
      ),
    ]),
  )

export function affectedPages(run: WikiRun, changes: readonly RepoChange[], cited: Cited) {
  const { wiki, items } = run
  const affected = new Map<string, Affected>()
  const touch = (page: WikiPage, score: number, repo?: string, from?: string) => {
    const found = affected.get(page.id) ?? { page, score: 0, late: false, from: new Map() }

    found.score += score
    if (repo && from && !found.from.has(repo)) found.from.set(repo, from)
    affected.set(page.id, found)

    return found
  }
  const citing = (key: string) => wiki.pages.filter((page) => cited.get(page.id)?.has(key))

  for (const row of wiki.waiting ?? []) {
    const page = wiki.pages.find((one) => one.id === row.page)

    if (page) touch(page, 0, row.repo, row.from).late = true
  }
  const looseFiles = new Map<string, ChangedFile[]>()

  for (const { repo, covered, since } of changes) {
    const { files = [], whole } = since.get(covered) ?? {}

    for (const file of files) {
      const owners = ownersOf(wiki.pages, repo, file.filename)

      for (const page of owners) touch(page, 1 / owners.length, repo, covered)
      if (!owners.length) looseFiles.set(repo, [...(looseFiles.get(repo) ?? []), file])
    }
    if (whole)
      for (const page of citing(`repo:${repo.toLowerCase()}`)) touch(page, 1, repo, covered)
  }
  const looseItems: WikiItem[] = []

  for (const item of items) {
    if (!wiki.itemsAt || item.at <= wiki.itemsAt) continue
    const pages = citing(item.key)

    for (const page of pages) touch(page, 1)
    if (!pages.length) looseItems.push(item)
  }
  const newBrief = wiki.brief !== undefined && wiki.brief !== run.brief
  const aboutProject = newBrief ? citing('project') : []

  for (const page of aboutProject) touch(page, 1)

  return {
    queue: inTurn([...affected.values()], wiki.pages),
    looseFiles,
    looseItems,
    looseBrief: newBrief && !aboutProject.length,
  }
}

/** What already waits goes first, as it came; then the pages the changes touch the most. */
function inTurn(rows: readonly Affected[], pages: readonly WikiPage[]): Affected[] {
  const order = new Map(pages.map((page, index) => [page.id, index]))
  const place = (row: Affected) => order.get(row.page.id) ?? 0
  const fresh = rows.filter((row) => !row.late)

  fresh.sort((a, b) => b.score - a.score || place(a) - place(b))

  return [...rows.filter((row) => row.late), ...fresh]
}

/** The first pages the owner of the update sees, and everything that waits for the next one. */
export function choose(queue: readonly Affected[], mine: ReadonlySet<string>) {
  const chosen = queue.filter((row) => mine.has(row.page.id)).slice(0, WIKI_LIMITS.updatePages)

  return { chosen, later: queue.filter((row) => !chosen.includes(row)) }
}
