// Writes and asks one request of an update: the pages it may rewrite, what changed about them, and
// the rest of the book by title, all of it only what that request's closed repositories allow.
import { redactReportText } from '@/mexerica/redaction'

import { parseUpdateReply } from './ai-parse'
import { updatePrompt } from './ai-prompt'
import { bookIndex } from './book-visibility'
import { sourceText } from './creation'
import { RunFailure } from './run-errors'
import { WIKI_LIMITS, mergeSources } from './schema'

import type { WikiOp } from './merge'
import type { ChangedFile } from './repo-files'
import type { WikiRun } from './run'
import type { WikiBlock, WikiSource } from './schema'
import type { UpdateRequest } from './update-plan'

const FILE_CHARS = 1_500
const COMMITS = 40
const FILES = 40
const MERGE = /^merge (?:pull request|branch|remote-tracking branch) /iu

export const pageText = (page: string, blocks: readonly WikiBlock[]) =>
  blocks
    .filter((block) => block.page === page)
    .map((block) => (block.heading ? `## ${block.heading}\n${block.text}` : block.text))
    .join('\n\n')

const rank = ({ filename, status }: ChangedFile) => {
  if (/(?:^|\/)(?:readme[^/]*|agents\.md|package\.json)$|\.md$/iu.test(filename)) return 0

  return status === 'modified' ? 2 : 1
}

function changesText({ repos }: UpdateRequest): string[] {
  let left: number = WIKI_LIMITS.diffChars / (repos.some((part) => part.whole) ? 2 : 1)

  return repos.flatMap(({ repo, files, commits }) => {
    const sorted = [...files].sort((a, b) => rank(a) - rank(b))
    const titles = commits.filter((title) => !MERGE.test(title)).slice(-COMMITS)
    const diffs = sorted.flatMap(({ filename, patch }) => {
      if (!patch || left < 200) return []
      const text = redactReportText(patch).slice(0, Math.min(FILE_CHARS, left))

      left -= text.length

      return [`--- ${filename}\n${text}`]
    })

    return [
      `## Changes in ${repo}`,
      ...(titles.length ? [`Commits:\n${redactReportText(titles.join('\n'))}`] : []),
      `Files:\n${sorted
        .slice(0, FILES)
        .map((file) => `${file.status ?? 'modified'} ${file.filename}`)
        .join('\n')}`,
      ...diffs,
    ]
  })
}

/** For a page added by the answer: the paths it is about instead of everything that was shown. */
function sourcesOfNewPage(request: UpdateRequest, sources: readonly WikiSource[]): WikiSource[] {
  return sources.map((source) => {
    if (source.kind !== 'repo') return source
    const files = request.repos.find((part) => part.repo === source.repo)?.files ?? []
    const about = [
      files.filter((file) => request.loose.has(file.filename)),
      files.filter((file) => file.status === 'added'),
      files,
    ].find((rows) => rows.length)

    return about
      ? { ...source, paths: about.slice(0, WIKI_LIMITS.blockPaths).map((file) => file.filename) }
      : source
  })
}

/** Nothing is asked when all the request was about was forgotten or closed since it was planned. */
export async function askUpdate(run: WikiRun, planned: UpdateRequest): Promise<WikiOp | null> {
  await run.check()
  const book = await run.view(planned.signature)
  const there = new Set([...book.pages.map((page) => page.id), ...planned.items.map((i) => i.key)])
  const request = {
    ...planned,
    pages: planned.pages.filter((page) => there.has(page.id)),
    items: run.items.filter((item) => there.has(item.key)),
  }

  if (!request.pages.length && !request.repos.length && !request.items.length && !request.brief)
    return null
  const asked = new Set(request.pages.map((page) => page.id))
  const blocks = book.blocks.filter((block) => asked.has(block.page))
  const whole = new Set(request.repos.filter((part) => part.whole).map((part) => part.repo))
  const reread = request.pages
    .map((page) => ({
      ...page,
      sources: page.sources.filter((source) => source.kind === 'repo' && whole.has(source.repo)),
    }))
    .filter((page) => page.sources.length)
  const data = [
    ...(request.pages.length
      ? [
          `Pages the change may touch:\n${request.pages
            .map((page) => `=== ${page.id}\n${pageText(page.id, blocks)}`)
            .join('\n\n')}`,
        ]
      : []),
    ...changesText(request),
    ...(reread.length
      ? [`Files as they are now:\n${await sourceText(run, reread, WIKI_LIMITS.rereadChars)}`]
      : []),
    ...(request.brief ? [run.brief] : []),
    ...(request.items.length
      ? [
          `Notes, documents and finished work:\n${request.items.map((item) => item.text).join('\n')}`,
        ]
      : []),
  ].join('\n\n')
  const sources = mergeSources(
    [
      ...[...request.pages, ...blocks].flatMap((row) => row.sources),
      ...request.items.map((item) => item.source),
      ...request.repos.map(({ repo, files }): WikiSource => ({
        kind: 'repo',
        repo,
        paths: files.map((file) => file.filename),
      })),
      ...(request.brief ? [{ kind: 'project' as const }] : []),
    ],
    WIKI_LIMITS.blockPaths,
  )
  const reply = await parseUpdateReply(
    await run.ask(updatePrompt({ index: bookIndex(book.pages, sources), data })),
    { sent: asked, known: new Set(book.pages.map((page) => page.id)) },
  )

  if (!reply) throw new RunFailure('ai_failed', true)

  return {
    reply,
    shown: new Set([...asked, ...blocks.map((block) => block.id)]),
    sources,
    pageSources: sourcesOfNewPage(request, sources),
  }
}
