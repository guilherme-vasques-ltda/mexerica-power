// Which changed files the Wiki ignores, and which pages are about a changed one.
import type { WikiPage } from './schema'

const LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
  'gemfile.lock',
  'composer.lock',
  'go.sum',
  'uv.lock',
  'pipfile.lock',
  'flake.lock',
  'pubspec.lock',
  'packages.lock.json',
])
const IMAGE_EXT = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'bmp',
  'tif',
  'tiff',
  'psd',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'mp3',
  'mp4',
  'mov',
  'webm',
  'wav',
  'ogg',
  'zip',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  '7z',
  'pdf',
  'svg',
])
const TEST_FOLDER = new Set([
  'test',
  'tests',
  '__tests__',
  '__mocks__',
  '__snapshots__',
  'fixture',
  'fixtures',
  'snapshot',
  'snapshots',
  'e2e',
])
const TRANSLATION_FOLDER = new Set([
  'locale',
  'locales',
  'i18n',
  'translation',
  'translations',
  'l10n',
  'lang',
])
const TRANSLATION_EXT = new Set(['po', 'pot', 'xliff', 'xlf', 'arb', 'xcstrings'])
const extOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '')
const stemOf = (name: string) => name.slice(0, name.lastIndexOf('.') || name.length)
const testName = (name: string) => {
  const stem = stemOf(name)

  return /\.(?:test|spec|e2e)$/u.test(stem) || /_(?:test|spec)$/u.test(stem)
}
const translationName = (name: string) =>
  TRANSLATION_EXT.has(extOf(name)) || name.includes('.i18n.')
const ignoredFolder = (folders: string[], names: Set<string>) =>
  folders.some((folder) => names.has(folder))

export function ignoredChange(path: string): boolean {
  const lower = path.toLowerCase()
  const parts = lower.split('/')
  const name = parts.pop() ?? lower

  if (LOCKFILES.has(name)) return true
  if (IMAGE_EXT.has(extOf(name))) return true
  if (ignoredFolder(parts, TEST_FOLDER) || testName(name)) return true

  return ignoredFolder(parts, TRANSLATION_FOLDER) || translationName(name)
}

const covers = (sourcePath: string, path: string) =>
  path === sourcePath || path.startsWith(`${sourcePath}/`)

/** The pages about a file: the ones naming the closest path to it, or none. */
export function ownersOf(pages: readonly WikiPage[], repo: string, file: string): WikiPage[] {
  let best = 0
  let owners: WikiPage[] = []

  for (const page of pages) {
    const depths = page.sources.flatMap((source) =>
      source.kind === 'repo' && source.repo.toLowerCase() === repo.toLowerCase()
        ? source.paths.filter((path) => covers(path, file)).map((path) => path.split('/').length)
        : [],
    )
    const depth = Math.max(0, ...depths)

    if (!depth || depth < best) continue
    if (depth > best) owners = []
    best = depth
    owners.push(page)
  }

  return owners
}
