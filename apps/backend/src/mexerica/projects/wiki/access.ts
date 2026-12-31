// Who sees a Wiki page or block: only someone who can see every source of it, checked again at
// each read. Hidden pages are removed whole, visible children rise to the nearest visible parent,
// and links to anything hidden become a fixed ellipsis without label or id.
import { conversationAccess } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { entries } from '@/mexerica/notebooks/store'
import { covers } from '@/mexerica/wiki-source'

import { deliverables } from '../deliverables/store'
import { noteTarget } from '../notes'

import { repoAccess } from './github'
import { WIKI_LIMITS, sourceKey, sourcesOf } from './schema'

import type { ProjectDoc } from '../schema'
import type { WikiBlock, WikiBook, WikiPage, WikiSource } from './schema'
import type { AgentConversation } from '@/lib/agent/db/shared'

const TARGET = /\]\([ <]*wiki:([a-z0-9-]+)/giu
const ANY_LINK = /wiki:([a-z0-9-]+)/giu

/** Where the label that closes at `end` opens, on the same line and after `from`. */
function labelStart(text: string, end: number, from: number): number {
  let depth = 1

  for (let at = end - 1; at >= from && text[at] !== '\n'; at -= 1) {
    if (text[at] === ']') depth += 1
    if (text[at] === '[') depth -= 1
    if (!depth) return at
  }

  return -1
}

/**
 * Links to a page outside `shown` lose label and id, and a line naming a hidden one goes whole. A
 * link to a `renamed` page takes its new name, since the old label is usually the old title.
 */
export function sanitizeWikiLinks(
  text: string,
  shown: ReadonlySet<string>,
  hidden: ReadonlySet<string> = new Set(),
  renamed: ReadonlyMap<string, string> = new Map(),
): string {
  let safe = ''
  let from = 0

  for (const link of text.matchAll(TARGET)) {
    const id = link[1] ?? ''
    const name = renamed.get(id)

    if (shown.has(id) && name === undefined) continue
    const start = labelStart(text, link.index, from)
    const end = text.indexOf(')', link.index + link[0].length)

    if (start < 0 || end < 0) continue
    safe += text.slice(from, start) + (name === undefined ? '…' : `[${name}](wiki:${id})`)
    from = end + 1
  }
  safe += text.slice(from)
  if (!hidden.size) return safe

  return safe
    .split('\n')
    .map((line) =>
      [...line.matchAll(ANY_LINK)].some(([, id]) => hidden.has(id ?? '')) ? '…' : line,
    )
    .join('\n')
}

/** What to call a page when its title may tell more than it should: its own first words. */
export function plainName(page: string, blocks: readonly WikiBlock[]): string {
  const text = blocks.find((block) => block.page === page)?.text ?? ''
  const words = sanitizeWikiLinks(text, new Set())
    .split('\n')
    .find((line) => /^\p{L}/u.test(line))
    ?.replaceAll(/[[\]*_`]/gu, '')
    .trim()

  if (!words) return '…'

  return words.length > WIKI_LIMITS.pageTitle
    ? `${words.slice(0, WIKI_LIMITS.pageTitle - 1).trimEnd()}…`
    : words
}

/** The closest ancestor of a page that is in `shown`. */
export function shownParent(
  pages: readonly WikiPage[],
  page: Pick<WikiPage, 'id'> & { parent?: string | undefined },
  shown: ReadonlySet<string>,
): string | undefined {
  const byId = new Map(pages.map((row) => [row.id, row]))
  const walked = new Set([page.id])
  let parent = page.parent

  while (parent && !walked.has(parent)) {
    if (shown.has(parent)) return parent
    walked.add(parent)
    parent = byId.get(parent)?.parent
  }

  return undefined
}

/** The book with only the pages and blocks `sees` lets through. */
export function filterBook(
  book: WikiBook,
  sees: (sources: readonly WikiSource[]) => boolean,
): WikiBook {
  const seen = book.pages.filter((page) => sees(page.sources))
  const shown = new Set(seen.map((page) => page.id))
  const hidden = new Set(book.pages.map((page) => page.id).filter((id) => !shown.has(id)))
  const visible = book.blocks.filter((block) => shown.has(block.page) && sees(block.sources))
  const renamed = new Map(
    seen
      .filter((page) => page.named && !sees(page.named))
      .map((page) => [page.id, plainName(page.id, visible)]),
  )
  const clean = (text: string) => sanitizeWikiLinks(text, shown, hidden, renamed)
  const refs = (ids: readonly string[]) => ids.filter((id) => shown.has(id))
  const pages = seen.map(({ parent: _parent, ...page }) => {
    const parent = shownParent(book.pages, { ...page, parent: _parent }, shown)
    const name = renamed.get(page.id)

    return {
      ...page,
      ...(parent ? { parent } : {}),
      title: name ?? clean(page.title),
      about: name ?? clean(page.about),
      depends: refs(page.depends),
      related: refs(page.related),
    }
  })
  const blocks = visible.map(({ outdated, ...block }) => ({
    ...block,
    ...(block.heading ? { heading: clean(block.heading) } : {}),
    text: clean(block.text),
    ...(outdated && sees(outdated.sources)
      ? {
          outdated: {
            ...outdated,
            ...(outdated.suggestion ? { suggestion: clean(outdated.suggestion) } : {}),
          },
        }
      : {}),
  }))

  return { pages, blocks }
}

type LiveWorks = Map<string, AgentConversation>

/** What still exists in the project, for anyone: a forgotten note or a removed repository is gone. */
async function living(project: ProjectDoc, sources: readonly WikiSource[]) {
  const ids = (kind: 'note' | 'deliverable') => [
    ...new Set(sources.flatMap((source) => (source.kind === kind ? [source.id] : []))),
  ]
  const noteIds = ids('note')
  const deliverableIds = ids('deliverable')
  const workIds = [
    ...new Set(sources.flatMap((source) => (source.kind === 'work' ? [source.sessionId] : []))),
  ]
  const [notes, files, rooms] = await Promise.all([
    noteIds.length
      ? entries()
          .find(
            {
              teamId: project.teamId,
              target: noteTarget(project._id),
              audience: 'project',
              _id: { $in: noteIds },
              sealed: { $exists: false },
              purged: { $ne: true },
              forgottenAt: null,
              $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
            },
            { projection: { _id: 1 } },
          )
          .toArray()
      : [],
    deliverableIds.length
      ? deliverables()
          .find(
            {
              teamId: project.teamId,
              projectId: project._id,
              _id: { $in: deliverableIds },
              deletedAt: { $exists: false },
            },
            { projection: { _id: 1 } },
          )
          .toArray()
      : [],
    workIds.length
      ? agentConversations()
          .find({ teamId: project.teamId, sessionId: { $in: workIds } })
          .project<AgentConversation>({
            sessionId: 1,
            userId: 1,
            teamId: 1,
            kind: 1,
            mexericaProjectId: 1,
            generalAccess: 1,
            public: 1,
            participantIds: 1,
            avatar: 1,
            external: 1,
            botTopicOf: 1,
          })
          .toArray()
      : [],
  ])
  const works: LiveWorks = new Map(
    rooms.filter((room) => covers(room, project)).map((room) => [room.sessionId, room]),
  )
  const alive = new Set<string>([
    'project',
    ...project.repos.map((repo) => `repo:${repo.fullName.toLowerCase()}`),
    ...notes.map((row) => `note:${row._id}`),
    ...files.map((row) => `deliverable:${row._id}`),
    ...[...works.keys()].map((id) => `work:${id}`),
  ])

  return { alive, works }
}

/** Whether a source still exists in the project, whoever asks. */
export async function livingSources(project: ProjectDoc, sources: readonly WikiSource[]) {
  const { alive } = await living(project, sources)

  return (source: WikiSource) => alive.has(sourceKey(source))
}

export type WikiEyes = {
  sees: (sources: readonly WikiSource[]) => boolean
  book: (book: WikiBook) => WikiBook
}

/**
 * What `viewerId` sees of anything written from `sources`; null is anyone who sees the project.
 * `assumed` repositories count as readable, only to tell what a missing GitHub account hides.
 */
export async function wikiEyes(
  project: ProjectDoc,
  viewerId: string | null,
  sources: readonly WikiSource[],
  assumed: ReadonlySet<string> = new Set(),
): Promise<WikiEyes> {
  const { alive, works } = await living(project, sources)
  const cited = new Set(sources.map(sourceKey))
  const seen = new Set<string>()

  await Promise.all(
    project.repos.map(async ({ fullName }) => {
      const key = `repo:${fullName.toLowerCase()}`

      if (!cited.has(key)) return
      if (assumed.has(fullName) || (await repoAccess(project.teamId, fullName, viewerId)).visible)
        seen.add(key)
    }),
  )
  for (const key of alive) {
    if (key.startsWith('repo:')) continue
    const room = key.startsWith('work:') ? works.get(key.slice(5)) : undefined

    if (!room || (viewerId && conversationAccess(room, viewerId, false))) seen.add(key)
  }
  const sees = (rows: readonly WikiSource[]) =>
    rows.length > 0 && rows.every((source) => seen.has(sourceKey(source)))

  return { sees, book: (book) => filterBook(book, sees) }
}

/** The only door from a stored book to a person, an AI or an Agent. */
export const visibleWiki = async (
  project: ProjectDoc,
  viewerId: string | null,
  book: WikiBook,
): Promise<WikiBook> => (await wikiEyes(project, viewerId, sourcesOf(book))).book(book)
