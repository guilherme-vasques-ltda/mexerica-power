// What the AI reads of a repository: an overview to plan the book, and the files a page is about to
// write that page. Everything is cleaned before leaving.
import { redactReportText } from '@/mexerica/redaction'

import { WIKI_LIMITS } from './schema'
import { ignoredChange } from './update-filter'

import type { WikiSource } from './schema'

export type RepoSnapshot = {
  repo: string
  sha: string
  files: string[]
  read: (path: string, maxBytes: number) => Promise<string | null>
}

const FOLDERS = 420
const DOCS = 160

const clean = (text: string, chars: number) =>
  redactReportText(text).replaceAll('\u0000', '').slice(0, chars)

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

    return path && text ? [`### ${path}\n${clean(text, chars)}`] : []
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
    .slice(0, 8)
}

/** The files behind `sources`, sharing one budget so every page gets its part. */
export async function sourceFiles(
  repos: ReadonlyMap<string, RepoSnapshot>,
  sources: readonly WikiSource[],
): Promise<string> {
  const picked = new Map<string, { repo: RepoSnapshot; path: string }>()

  for (const source of sources) {
    const repo = source.kind === 'repo' ? repos.get(source.repo.toLowerCase()) : undefined

    if (source.kind !== 'repo' || !repo) continue
    for (const path of source.paths.flatMap((row) => filesOf(repo.files, row)))
      picked.set(`${repo.repo}/${path}`, { repo, path })
  }
  const each = Math.max(1_200, Math.floor(WIKI_LIMITS.sourceChars / Math.max(1, picked.size)))
  const sections: string[] = []
  let left: number = WIKI_LIMITS.sourceChars

  for (const [name, { repo, path }] of picked) {
    if (left < 200) break
    const raw = await repo.read(path, 200_000)

    if (!raw?.trim()) continue
    const text = clean(raw, Math.min(each, left, 9_000))

    left -= text.length
    sections.push(`### ${name}\n${text}`)
  }

  return sections.join('\n\n')
}
