// What the AI reads of a repository: an overview to plan the book, and the files a page is about to
// write that page. Everything is cleaned before leaving.
import { redactReportText } from '@/mexerica/redaction'

import { WIKI_LIMITS } from './schema'
import { ignoredChange } from './update-filter'

import type { WikiPage } from './schema'

export type RepoSnapshot = {
  repo: string
  sha: string
  files: string[]
  read: (path: string, maxBytes: number) => Promise<string | null>
}

const FOLDERS = 420
const DOCS = 160
const FOLDER_FILES = 8

const clean = (text: string) => redactReportText(text).replaceAll('\u0000', '')

const rank = (path: string) => {
  if (/readme\.md$/iu.test(path)) return 0
  if (/\.md$/iu.test(path)) return 1

  return /(?:index|schema|main|service|routes)\.\w+$/iu.test(path) ? 2 : 3
}
const depth = (path: string) => path.split('/').length

/** Folders with their file counts, the documents, and the texts that introduce the repository. */
export async function repoOverview({ files, read }: RepoSnapshot): Promise<string> {
  const counts = new Map<string, number>()

  for (const file of files) {
    const parts = file.split('/')

    for (let level = 1; level <= Math.min(5, parts.length - 1); level += 1) {
      const folder = parts.slice(0, level).join('/')

      counts.set(folder, (counts.get(folder) ?? 0) + 1)
    }
  }
  const folders = [...counts]
    .filter(([, count]) => count > 2 || counts.size < 40)
    .sort((a, b) => depth(a[0]) - depth(b[0]) || b[1] - a[1])
    .slice(0, FOLDERS)
    .map(([folder, count]) => `${folder} (${String(count)})`)
  const docs = files.filter(
    (path) => /(?:^|\/)docs?\/.*\.md$|(?:^|\/)readme\.md$/iu.test(path) && !/vendor/iu.test(path),
  )
  const intro = async (name: RegExp, chars: number) => {
    const path = files.find((file) => name.test(file))
    const text = path ? await read(path, 80_000) : null

    return path && text ? [`### ${path}\n${clean(text).slice(0, chars)}`] : []
  }

  return [
    ...(folders.length ? [`Folders (files):\n${folders.join('\n')}`] : []),
    `Files at the top:\n${files
      .filter((file) => !file.includes('/'))
      .slice(0, 60)
      .join('\n')}`,
    ...(docs.length ? [`Documents:\n${docs.slice(0, DOCS).join('\n')}`] : []),
    ...(await intro(/^readme(?:\.\w+)?$/iu, 16_000)),
    ...(await intro(/^agents\.md$/iu, 5_000)),
  ].join('\n\n')
}

function filesOf(files: readonly string[], sourcePath: string): string[] {
  if (files.includes(sourcePath)) return [sourcePath]

  return files
    .filter((file) => file.startsWith(`${sourcePath}/`) && !ignoredChange(file))
    .sort((a, b) => rank(a) - rank(b) || depth(a) - depth(b) || a.localeCompare(b))
    .slice(0, FOLDER_FILES)
}

/** A page to read for: what it is written from, and what it is about. */
export type Subject = Pick<WikiPage, 'title' | 'about' | 'sources'>

/** Where a text goes on to something else: a blank line, a heading or an item of a list. */
const PART = /\n\s*\n|\n(?=(?:[-*]|#{1,4}) )/u
const plainWords = (text: string) =>
  new Set(
    text
      .normalize('NFKD')
      .replaceAll(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\d]{4,}/gu),
  )

/** The start of a long text and the parts of it that tell the most of the subject, in their order. */
export function excerpt(text: string, chars: number, subject: string): string {
  if (text.length <= chars) return text
  const wanted = [...plainWords(subject)]
  const parts = text.split(PART)
  const spoken = parts.map(plainWords)
  // A word said all over the text tells little; one said in a single part points at it.
  const weight = new Map(
    wanted.map((word) => [word, 1 / Math.max(1, spoken.filter((row) => row.has(word)).length)]),
  )
  const score = (index: number) =>
    wanted.reduce((sum, word) => sum + (spoken[index]!.has(word) ? weight.get(word)! : 0), 0)
  const opening = text.slice(0, Math.floor(chars / 4))
  const ranked = parts
    .map((part, index) => ({ part, index, score: score(index) }))
    .slice(opening.split(PART).length)
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
  const kept: typeof ranked = []
  let left = chars - opening.length

  for (const row of ranked) {
    if (left < 200) break
    const part = row.part.slice(0, left)

    kept.push({ ...row, part })
    left -= part.length + 2
  }
  if (!kept.length) return text.slice(0, chars)
  kept.sort((a, b) => a.index - b.index)

  return [opening, ...kept.map((row) => row.part)].join('\n\n')
}

/** The files the pages are about: every page gets its part of one budget, its first files first. */
export async function sourceFiles(
  repos: ReadonlyMap<string, RepoSnapshot>,
  pages: readonly Subject[],
  chars: number = WIKI_LIMITS.sourceChars,
): Promise<string> {
  const seen = new Set<string>()
  const sections: string[] = []
  let left = chars

  for (const [index, page] of pages.entries()) {
    const files = page.sources.flatMap((source) => {
      const repo = source.kind === 'repo' ? repos.get(source.repo.toLowerCase()) : undefined

      if (source.kind !== 'repo' || !repo) return []
      const found = source.paths.map((path) => filesOf(repo.files, path))

      // The first file of each path, then the second of each.
      return Array.from({ length: FOLDER_FILES }, (_, turn) =>
        found.flatMap((list) => list.slice(turn, turn + 1)),
      )
        .flat()
        .map((path) => ({ repo, path }))
    })
    const share = Math.floor(left / (pages.length - index))
    const each = Math.max(1_200, Math.floor(share / Math.min(4, Math.max(1, files.length))))
    let mine = share

    for (const { repo, path } of files) {
      const name = `${repo.repo}/${path}`

      if (mine < 200) break
      // Another page may need other parts of a long document, but not the same file of code again.
      if (seen.has(name) && !/\.md$/iu.test(path)) continue
      const raw = await repo.read(path, 200_000)

      if (!raw?.trim()) continue
      const text = excerpt(clean(raw), Math.min(each, mine), `${page.title} ${page.about}`)

      seen.add(name)
      mine -= text.length
      left -= text.length
      sections.push(`### ${name}\n${text}`)
    }
  }

  return sections.join('\n\n')
}
