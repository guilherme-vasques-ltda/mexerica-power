// Every content each path of the copy has had, as far as Git and the disk know.
import { lstat } from 'node:fs/promises'
import path from 'node:path'

import { ignoredFiles } from './ignored.ts'

import type { Git } from './changes.ts'

export type Version = { path: string; oid: string }

// Regular files only: the content of a link or of a nested repository is never read.
const regular = (mode: string) => mode.startsWith('100')

/** The files of a commit. */
export async function treeVersions(git: Git, commit: string) {
  const output = await git(['ls-tree', '-r', '-z', '--full-tree', commit])

  return output
    .toString()
    .split('\0')
    .flatMap((entry): Version[] => {
      const [header = '', file] = entry.split('\t')
      const [mode = '', , oid] = header.split(' ')

      return file && oid && regular(mode) ? [{ path: file, oid }] : []
    })
}

/** What an index listed by `ls-files -s -z` holds, conflicts included. */
export function indexVersions(listing: Buffer) {
  return listing
    .toString()
    .split('\0')
    .flatMap((entry): Version[] => {
      const [header = '', file] = entry.split('\t')
      const [mode = '', oid] = header.split(' ')

      return file && oid && regular(mode) ? [{ path: file, oid }] : []
    })
}

/**
 * Both sides of every change of every commit since the base, deleted files included, and the
 * commits that changed an ignore file.
 */
export async function history(git: Git, base: string) {
  const output = await git([
    'log',
    '-m',
    '--no-renames',
    '--no-show-signature',
    '--raw',
    '--no-abbrev',
    '-z',
    '--format=%H',
    `${base}..HEAD`,
    '--',
  ])
  const tokens = output.toString().split('\0')
  const versions: Version[] = []
  const ruled = new Set<string>()
  let commit = ''

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!.trimStart()

    if (!token.startsWith(':')) {
      if (token) commit = token
      continue
    }
    const [oldMode = '', newMode = '', oldOid = '', newOid = ''] = token.slice(1).split(' ')
    const file = tokens[++index]

    if (!file || !commit) throw new Error('Unreadable Git history')
    if (isIgnoreFile(file)) ruled.add(commit)
    if (regular(oldMode)) versions.push({ path: file, oid: oldOid })
    if (regular(newMode)) versions.push({ path: file, oid: newOid })
  }

  return { versions, ruled: [...ruled] }
}

const isIgnoreFile = (name: string) => name === '.gitignore' || name.endsWith('/.gitignore')
const ignoreFiles = (versions: Version[]) =>
  versions
    .filter((version) => isIgnoreFile(version.path))
    .sort((a, b) => a.path.localeCompare(b.path) || a.oid.localeCompare(b.oid))

/**
 * The ignore files of each state that differs from the disk's: the base, each commit that changed
 * one and the index. None when no `.gitignore` changed.
 */
export async function pastRules(
  git: Git,
  commits: string[],
  states: { disk: Version[]; others: Version[][] },
) {
  const key = (files: Version[]) => JSON.stringify(files)
  const seen = new Set([key(ignoreFiles(states.disk))])
  const rules: Version[][] = []
  const add = (versions: Version[]) => {
    const files = ignoreFiles(versions)

    if (files.length > 0 && !seen.has(key(files))) rules.push(files)
    seen.add(key(files))
  }

  states.others.forEach(add)
  for (const commit of commits) add(await treeVersions(git, commit))

  return rules
}

/** The ignored files of these checkouts, saved among the snapshot's temporary objects. */
export async function ignoredVersions(git: Git, roots: string[]) {
  const versions: Version[] = []

  for (const root of roots) {
    const names: string[] = []

    for (const name of await ignoredFiles(root)) {
      if ((await lstat(path.join(root, name))).isFile()) names.push(name)
    }
    if (names.length === 0) continue
    // One path a line: a name with a break in it would read as two.
    if (names.some((name) => name.includes('\n'))) throw new Error('Unreadable file name')
    const input = names.map((name) => `${path.join(root, name)}\n`).join('')
    const oids = (await git(['hash-object', '-w', '--stdin-paths'], { input }))
      .toString()
      .trim()
      .split('\n')

    for (const [index, name] of names.entries()) versions.push({ path: name, oid: oids[index]! })
  }

  return versions
}

/** Which of these files sit under a folder of the copy that has a `.git` of its own. */
export async function inNestedRepository(root: string, names: string[]) {
  const folders = new Map<string, Promise<boolean>>()
  const marked = (folder: string) => {
    let known = folders.get(folder)

    known ??= lstat(path.join(root, folder, '.git')).then(
      () => true,
      (error: unknown) => {
        const { code } = error as { code?: unknown }

        if (code === 'ENOENT' || code === 'ENOTDIR') return false
        throw error
      },
    )
    folders.set(folder, known)

    return known
  }
  const nested = new Set<string>()

  for (const name of names) {
    const parts = name.split('/')

    for (let depth = 1; depth < parts.length; depth++)
      if (await marked(parts.slice(0, depth).join('/'))) nested.add(name)
  }

  return nested
}
