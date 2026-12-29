import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { LOCALES } from '../src/i18n/languages.ts'

import type { Plugin } from 'vite'

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FOLDER = 'src/mexerica/whats-new/releases'
/** What each pull request adds for the version to come. It stays out of the app. */
const NEXT = 'next.json'
const KINDS = ['new', 'improved', 'fixed']

const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0

function newsProblems(name: string, raw: string): string[] {
  let news: { date?: unknown; items?: unknown }

  try {
    news = JSON.parse(raw) as typeof news
  } catch {
    return [`${name} is not valid JSON`]
  }
  const out: string[] = []

  if (name === NEXT) return itemProblems(name, news.items)
  if (typeof news.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(news.date))
    out.push(`${name} needs a date like 2026-12-29`)

  return [...out, ...itemProblems(name, news.items)]
}

function itemProblems(name: string, items: unknown): string[] {
  if (!Array.isArray(items) || items.length === 0) return [`${name} has no items`]
  const out: string[] = []

  for (const [i, item] of (items as { kind?: string; text?: Record<string, string> }[]).entries()) {
    const at = `${name}, item ${String(i + 1)}`
    const text = item.text ?? {}
    const missing = LOCALES.map(({ code }) => code).filter((code) => !text[code]?.trim())
    const untranslated = LOCALES.map(({ code }) => code).filter(
      (code) => code !== 'en' && text[code] && text[code] === text.en,
    )
    const unclosed = Object.keys(text).filter((code) => text[code].split('**').length % 2 === 0)

    if (!KINDS.includes(item.kind ?? '')) out.push(`${at}: kind must be ${KINDS.join(', ')}`)
    if (missing.length > 0) out.push(`${at}: missing in ${missing.join(', ')}`)
    if (untranslated.length > 0) out.push(`${at}: still in English in ${untranslated.join(', ')}`)
    if (unclosed.length > 0) out.push(`${at}: unclosed ** in ${unclosed.join(', ')}`)
  }

  return out
}

/** Why this version cannot ship: its news, in every language, goes inside the app. */
export function releaseNewsProblems(app = APP): string[] {
  const { version } = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8')) as {
    version: string
  }
  const folder = path.join(app, FOLDER)
  const index = readFileSync(path.join(folder, 'index.ts'), 'utf8')
  const files = readdirSync(folder).filter((name) => name.endsWith('.json'))
  const out: string[] = []

  if (!existsSync(path.join(folder, `${version}.json`)))
    out.push(`Desktop ${version} has no news: rename ${FOLDER}/${NEXT} to ${version}.json`)

  for (const name of files) {
    out.push(...newsProblems(name, readFileSync(path.join(folder, name), 'utf8')))
    if (name === NEXT) continue
    const of = name.replace(/\.json$/, '')

    if (newer(of, version)) out.push(`${name} is newer than Desktop ${version}`)
    if (!index.includes(`'${of}': () => import('./${name}'`))
      out.push(`${name} is not listed in ${FOLDER}/index.ts`)
  }

  return out
}

/** Stops the build, before anything is signed or uploaded. The version's pull request fails first,
 * in release-news.test.ts. */
export function mexericaReleaseNews(): Plugin {
  return {
    name: 'mexerica-release-news',
    apply: 'build',
    buildStart() {
      const problems = releaseNewsProblems()

      if (problems.length > 0)
        throw new Error(`${problems.join('\n')}\nSee docs/releases/README.md, "Novidades".`)
    },
  }
}
