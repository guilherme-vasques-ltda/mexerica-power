// Decides what one update asks the AI: which pages the changes touch, up to eight of them, what
// belongs to no page yet, and what waits for the next update. Nothing touched is ever forgotten.
import { affectedPages, choose, citedBy } from './affected'
import { groupPages, signatureOf } from './book-visibility'
import { WIKI_LIMITS } from './schema'
import { ownersOf } from './update-filter'

import type { Affected, Cited } from './affected'
import type { Comparison, RepoChange } from './changes'
import type { WikiItem } from './items'
import type { ChangedFile } from './repo-files'
import type { WikiRun } from './run'
import type { WikiPage, WikiWaiting } from './schema'

export type RepoPart = {
  repo: string
  files: ChangedFile[]
  commits: string[]
  /** The page has to be read against its files again, not against a list of changes. */
  whole: boolean
}
export type UpdateRequest = {
  signature: string
  pages: WikiPage[]
  repos: RepoPart[]
  items: WikiItem[]
  brief: boolean
  /** Files no page is about, which a new page would be about. */
  loose: Set<string>
}
export type UpdatePlan = { requests: UpdateRequest[]; waiting: WikiWaiting[]; itemsAt?: Date }

export async function planUpdate(run: WikiRun, changes: RepoChange[]): Promise<UpdatePlan> {
  const { wiki, items } = run
  const cited = citedBy(wiki)
  const { queue, looseFiles, looseItems, looseBrief } = affectedPages(run, changes, cited)
  const { chosen, later } = choose(queue, new Set((await run.view()).pages.map((page) => page.id)))
  const requests = groups(run, chosen, cited).map(({ signature, pages }): UpdateRequest => {
    const rows = chosen.filter((row) => pages.includes(row.page))
    const keys = new Set(pages.flatMap((page) => [...(cited.get(page.id) ?? [])]))

    return {
      signature,
      pages,
      repos: changes.flatMap((change) => partOf(run, change, rows)),
      items: items.filter((item) => keys.has(item.key)),
      brief: keys.has('project'),
      loose: new Set(),
    }
  })

  addLooseFiles(run, requests, changes, looseFiles)
  const now = looseItems.slice(0, WIKI_LIMITS.looseItems)

  if (now.length || looseBrief)
    requests.push({ ...emptyRequest(''), items: now, brief: looseBrief })
  const last = looseItems.length > now.length ? now.at(-1) : items.at(-1)

  return {
    requests,
    waiting: later.flatMap(({ page, from }): WikiWaiting[] =>
      from.size
        ? [...from].map(([repo, commit]) => ({ page: page.id, repo, from: commit }))
        : [{ page: page.id }],
    ),
    ...(wiki.itemsAt && last ? { itemsAt: last.at } : {}),
  }
}

/** Files no page is about join a request that may already see their repository, or get their own. */
function addLooseFiles(
  run: WikiRun,
  requests: UpdateRequest[],
  changes: readonly RepoChange[],
  loose: ReadonlyMap<string, ChangedFile[]>,
) {
  for (const { repo, covered, since } of changes) {
    const files = loose.get(repo)

    if (!files) continue
    const signature = signatureOf([{ kind: 'repo', repo, paths: [] }], run.closed)
    let request = requests.find((row) => row.signature === signature)

    if (!request) {
      request = emptyRequest(signature)
      requests.push(request)
    }
    const part = request.repos.find((row) => row.repo === repo)

    if (part) part.files.push(...files)
    else
      request.repos.push({ repo, files, commits: since.get(covered)?.commits ?? [], whole: false })
    for (const file of files) request.loose.add(file.filename)
  }
}

const emptyRequest = (signature: string): UpdateRequest => ({
  signature,
  pages: [],
  repos: [],
  items: [],
  brief: false,
  loose: new Set(),
})

/** Pages that cite notes or Works go in small groups, so what one cites does not reach many. */
function groups(run: WikiRun, chosen: readonly Affected[], cited: Cited) {
  const plain = (page: WikiPage) =>
    [...(cited.get(page.id) ?? [])].every((key) => key === 'project' || key.startsWith('repo:'))
  const pages = chosen.map((row) => row.page)

  return [
    ...groupPages(pages.filter(plain), run.closed, WIKI_LIMITS.updatePages),
    ...groupPages(
      pages.filter((page) => !plain(page)),
      run.closed,
      WIKI_LIMITS.itemPages,
    ),
  ]
}

/** The files of one repository's change that the given pages are about. */
function partOf(run: WikiRun, change: RepoChange, rows: readonly Affected[]): RepoPart[] {
  const files = new Map<string, ChangedFile>()
  const used: Comparison[] = []

  for (const [from, since] of change.since) {
    const pages = rows.filter((row) => row.from.get(change.repo) === from).map((row) => row.page)

    if (!pages.length) continue
    used.push(since)
    for (const file of since.files)
      if (
        !files.has(file.filename) &&
        ownersOf(run.wiki.pages, change.repo, file.filename).some((page) => pages.includes(page))
      )
        files.set(file.filename, file)
  }
  if (!used.length) return []

  return [
    {
      repo: change.repo,
      files: [...files.values()],
      commits: [...new Set(used.flatMap((since) => since.commits))],
      whole: used.some((since) => since.whole),
    },
  ]
}
