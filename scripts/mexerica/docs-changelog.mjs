#!/usr/bin/env node
// Writes an app version's entry into the Mintlify changelog page of the docs repository:
//   node scripts/mexerica/docs-changelog.mjs <changelog.mdx> <entry.mdx>
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const PLATFORMS = [
  ['macOS', 'Mac'],
  ['Windows', 'Windows'],
  ['Linux', 'Linux'],
]

/** A pull request title as plain text, so Markdown, HTML and MDX never read it as markup. */
export function plainTitle(title) {
  return title.replace(/[<>{}]/gu, (c) => `&#${c.codePointAt(0)};`)
}

/** The entry for the Mintlify changelog page, in the docs repository. */
export function renderChangelog({ version, summary, date, downloads = [] }) {
  const tags = PLATFORMS.filter(([prefix]) =>
    downloads.some(({ label }) => label.startsWith(prefix)),
  ).map(([, tag]) => `"${tag}"`)
  const attributes = tags.length > 0 ? ` tags={[${tags.join(', ')}]}` : ''
  const body = summary.trim().replaceAll(/^### (.+)$/gmu, '**$1**')

  return `<Update label="${version}" description="${date.toISOString().slice(0, 10)}"${attributes}>\n\n${body}\n\n</Update>\n`
}

/** The changelog page with the entry of its version replaced, or added before the newest one. */
export function insertChangelog(page, entry) {
  const label = entry.match(/^<Update label="([^"]+)"/u)?.[1]

  if (!label) throw new Error('The entry must start with <Update label="...">')
  const current = new RegExp(
    `<Update label="${label.replaceAll('.', '\\.')}"[\\s\\S]*?</Update>\\n`,
    'u',
  )

  if (current.test(page)) return page.replace(current, () => entry)
  const first = page.indexOf('<Update ')

  return first === -1
    ? `${page.trimEnd()}\n\n${entry}`
    : `${page.slice(0, first)}${entry}\n${page.slice(first)}`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [page, entry] = process.argv.slice(2)

  writeFileSync(page, insertChangelog(readFileSync(page, 'utf8'), readFileSync(entry, 'utf8')))
}
