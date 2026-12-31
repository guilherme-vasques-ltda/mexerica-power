// Plans and writes pages: the whole book the first time, and later the pages of a repository that
// joined the project or of a page that lost a source. Each step is saved, so a run that stops goes on.
import { parsePageWrites } from './ai-parse'
import { outlinePrompt, writePrompt } from './ai-prompt'
import { bookIndex, groupPages } from './book-visibility'
import { readOutline } from './outline'
import { RunFailure } from './run'
import { WIKI_LIMITS, mergeSources, newId, sourceKey } from './schema'
import { repoOverview, sourceFiles } from './source-data'

import type { ProjectRepo } from '../schema'
import type { PageDraft } from './ai-parse'
import type { WikiRun } from './run'
import type { WikiBlock, WikiBook, WikiPage, WikiSource } from './schema'
import type { RepoSnapshot } from './source-data'

/** The most pages one outline plans. */
const OUTLINE = 60

const keyOf = (repo: ProjectRepo) => repo.fullName.toLowerCase()

async function snapshotsOf(run: WikiRun, repos: readonly ProjectRepo[]) {
  const found: (RepoSnapshot & { etag?: string })[] = []

  for (const repo of repos) {
    try {
      const snapshot = await run.snapshot(repo)

      if (snapshot) found.push(snapshot)
    } catch {
      run.unread += 1
    }
  }

  return found
}

/**
 * Plans pages for what the book does not cover yet. Open repositories and the project's own words
 * go together; each closed repository goes alone, so no other page is named after what it holds.
 */
export async function planBook(run: WikiRun) {
  const fresh = run.repos.filter((repo) => !run.wiki.heads[repo.fullName])
  const project = !run.wiki.itemsAt && Boolean(run.project.instructions.trim() || run.items.length)

  await planPages(
    run,
    '',
    fresh.filter((repo) => !run.closed.has(keyOf(repo))),
    project,
  )
  for (const repo of fresh)
    if (run.closed.has(keyOf(repo))) await planPages(run, keyOf(repo), [repo], false)
}

async function planPages(
  run: WikiRun,
  signature: string,
  repos: readonly ProjectRepo[],
  project: boolean,
) {
  const snapshots = await snapshotsOf(run, repos)
  const room = Math.min(OUTLINE, WIKI_LIMITS.pages - run.wiki.pages.length)

  if (!snapshots.length && !project) return
  const known = (await run.view(signature)).pages
  const items = project ? run.items : []
  const data = [
    ...(await Promise.all(
      snapshots.map(async (row) => `## repository: ${row.repo}\n${await repoOverview(row)}`),
    )),
    ...(project
      ? [`## project\n${[run.brief, ...items.map((item) => item.text)].join('\n')}`]
      : []),
  ].join('\n\n')
  const pages =
    room > 0
      ? await readOutline(
          await run.ask(
            outlinePrompt({
              room,
              code: snapshots.length > 0,
              project,
              repos: snapshots.map((row) => row.repo),
              index: bookIndex(known),
              data,
            }),
          ),
          {
            repos: snapshots,
            items: new Map(items.map((item) => [item.key, item.source])),
            ...(signature ? { must: repos[0]!.fullName } : {}),
            known,
            taken: new Set([...run.wiki.pages, ...run.wiki.blocks].map((row) => row.id)),
            room,
            now: run.deps.now(),
          },
        )
      : []

  if (!pages) throw new RunFailure('ai_failed', true)
  await run.save({
    draft: true,
    apply: (current) => ({
      pages: [...current.pages, ...pages],
      blocks: current.blocks,
      set: {
        locale: run.locale,
        toWrite: [...(current.toWrite ?? []), ...pages.map((page) => page.id)],
        heads: {
          ...current.heads,
          ...Object.fromEntries(snapshots.map((row) => [row.repo, row.sha])),
        },
        headEtags: {
          ...current.headEtags,
          ...Object.fromEntries(
            snapshots.flatMap((row) => (row.etag ? [[row.repo, row.etag]] : [])),
          ),
        },
        ...(project ? { itemsAt: items.at(-1)?.at ?? run.deps.now(), brief: run.brief } : {}),
      },
    }),
  })
}

/** Everything the given sources say now: files, notes, Works and the project's own words. */
export async function sourceText(run: WikiRun, sources: readonly WikiSource[]): Promise<string> {
  const cited = new Set(sources.map(sourceKey))
  const repos = run.repos.filter((repo) => cited.has(`repo:${keyOf(repo)}`))
  const files = await sourceFiles(
    new Map((await snapshotsOf(run, repos)).map((row) => [row.repo.toLowerCase(), row])),
    sources,
  )

  return [
    files,
    cited.has('project') ? run.brief : '',
    ...run.items.filter((item) => cited.has(item.key)).map((item) => item.text),
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** Writes every page still without text, three at a time. */
export async function writeBook(run: WikiRun) {
  const again = new Set<string>()

  for (;;) {
    const waiting = new Set(run.wiki.toWrite)
    const todo = (await run.view()).pages.filter((page) => waiting.has(page.id))
    const first = todo.filter((page) => !again.has(page.id))
    // A page the AI skipped is asked for once more on its own, and then leaves the book.
    const [group] = first.length
      ? groupPages(first, run.closed, WIKI_LIMITS.createGroup)
      : groupPages(todo, run.closed, 1)

    if (!group) return
    const sources = group.pages.flatMap((page) => page.sources)
    const unread = run.unread
    const data = await sourceText(run, sources)

    if (run.unread > unread) throw new RunFailure('repo_unavailable', true)
    const drafts = data
      ? await parsePageWrites(
          await run.ask(
            writePrompt({
              index: bookIndex((await run.view(group.signature)).pages),
              pages: group.pages,
              data,
            }),
          ),
          new Set(group.pages.map((page) => page.id)),
        )
      : new Map<string, PageDraft>()

    if (!drafts) throw new RunFailure('ai_failed', true)
    const skipped = group.pages.map((page) => page.id).filter((id) => !drafts.has(id))
    const dropped = new Set(skipped.filter((id) => !data || again.has(id)))

    for (const id of skipped) again.add(id)
    await run.save({
      draft: true,
      apply: (current) => ({
        ...withoutPages(writePages(current, drafts, sources), dropped),
        set: {
          toWrite: (current.toWrite ?? []).filter((id) => !drafts.has(id) && !dropped.has(id)),
        },
      }),
    })
  }
}

/** Puts written pages in the book. A person's block stays as it is, where its heading was. */
function writePages(
  book: WikiBook,
  drafts: ReadonlyMap<string, PageDraft>,
  sources: readonly WikiSource[],
): WikiBook {
  const taken = new Set([...book.pages, ...book.blocks].map((row) => row.id))
  const written = [...drafts].flatMap(([page, draft]) => {
    const old = book.blocks.filter((block) => block.page === page)
    const placed = draft.blocks.map((part): WikiBlock => {
      const same = old.find((block) => block.heading === part.heading)

      if (same && same.by !== 'ai') return same
      const id = same?.id ?? newId(part.heading ?? `${page}-intro`, taken)

      taken.add(id)

      return { id, page, ...part, by: 'ai', sources: mergeSources(sources, WIKI_LIMITS.blockPaths) }
    })

    return [
      ...placed,
      ...old.filter((block) => block.by !== 'ai' && !placed.some((row) => row.id === block.id)),
    ]
  })
  const untitled = (page: WikiPage) => page.title === page.about

  return {
    pages: book.pages.map((page) => {
      const draft = drafts.get(page.id)

      return draft?.title && untitled(page)
        ? { ...page, title: draft.title, about: draft.about ?? draft.title }
        : page
    }),
    blocks: [...book.blocks.filter((block) => !drafts.has(block.page)), ...written].slice(
      0,
      WIKI_LIMITS.blocks,
    ),
  }
}

/** Takes pages out; what was inside them moves up. One holding a person's text stays. */
export function withoutPages(book: WikiBook, gone: ReadonlySet<string>): WikiBook {
  const kept = new Set(book.blocks.filter((block) => block.by !== 'ai').map((block) => block.page))
  const out = new Map(
    book.pages
      .filter((page) => gone.has(page.id) && !kept.has(page.id))
      .map((page) => [page.id, page]),
  )

  if (!out.size) return book

  return {
    pages: book.pages
      .filter((page) => !out.has(page.id))
      .map(({ parent, ...page }) => {
        let up = parent

        while (up && out.has(up)) up = out.get(up)!.parent

        return {
          ...page,
          ...(up ? { parent: up } : {}),
          depends: page.depends.filter((id) => !out.has(id)),
          related: page.related.filter((id) => !out.has(id)),
        }
      }),
    blocks: book.blocks.filter((block) => !out.has(block.page)),
  }
}
