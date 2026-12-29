#!/usr/bin/env node
// Writes a Desktop version's news into the changelog page of every language the docs repository has:
//   node scripts/mexerica/release-news.mjs <X.Y.Z> <docs-folder>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { insertChangelog, plainTitle, renderChangelog } from './docs-changelog.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const LABELS = { new: 'New', improved: 'Improved', fixed: 'Fixed' }

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

/** The news the app shows for a version, or undefined for a version from before them. */
export function readNews(version, root = ROOT) {
  const file = join(root, `apps/desktop/src/mexerica/whats-new/releases/${version}.json`)

  return existsSync(file) ? readJson(file) : undefined
}

/** The news as a Markdown list, in one of the app's languages. */
export function renderNews(news, locale) {
  const texts =
    locale === 'en' ? {} : readJson(join(ROOT, `apps/desktop/src/i18n/locales/${locale}.json`))
  const label = (kind) => texts[`${LABELS[kind]}|release news`] ?? LABELS[kind]

  return news.items
    .map(({ kind, text }) => `- **${label(kind)}:** ${plainTitle(text[locale])}`)
    .join('\n')
}

/** What was written for a release: its own file in docs/releases, or the news in the Desktop app. */
export function writtenNotes(component, version, file) {
  if (existsSync(file)) return readFileSync(file, 'utf8')
  const news = component === 'desktop' ? readNews(version, '.') : undefined

  return news && renderNews(news, 'pt-BR')
}

/** `pt-br`, the folder of a language in the docs repository, as the app names it: `pt-BR`. */
const appLocale = (folder) => folder.replace(/-\w+$/u, (region) => region.toUpperCase())

export function writeNews(version, docs) {
  const news = readNews(version)

  if (!news) throw new Error(`Desktop ${version} has no news`)
  const folders = readdirSync(docs).filter((name) => existsSync(join(docs, name, 'changelog.mdx')))

  if (folders.length === 0) throw new Error(`${docs} has no changelog page`)
  for (const folder of folders) {
    const page = join(docs, folder, 'changelog.mdx')
    const entry = renderChangelog({
      version,
      summary: renderNews(news, appLocale(folder)),
      date: new Date(news.date),
      downloads: ['macOS', 'Windows', 'Linux'].map((label) => ({ label })),
    })

    writeFileSync(page, insertChangelog(readFileSync(page, 'utf8'), entry))
  }

  return folders
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [version, docs] = process.argv.slice(2)

  console.log(writeNews(version, docs).join(' '))
}
