// Before a conversation moves away: how much of its project folder was never sent to GitHub.
// Read-only, never fetches, and only counts leave this computer: no names, paths or contents.
import { readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

import { gitMarker } from '../../../project-memory/sources-git.ts'
import {
  commitOf,
  gitStatusRecords,
  inspectGit,
  repository,
  verifyGitConfig,
} from '../../../project-workspaces/git.ts'

const MAX_PATH = 4096
const MAX_REPOSITORIES = 20
/** Shorter than the server's wait. */
const TIMEOUT_MS = 6_000

type Unsent = { files: number; commits: number; noRemote: boolean }

export function isFolderPath(path: unknown): path is string {
  return (
    typeof path === 'string' && path.length <= MAX_PATH && !path.includes('\0') && isAbsolute(path)
  )
}

async function changedFiles(root: string) {
  let files = 0
  let renamed = false

  for await (const record of gitStatusRecords(root)) {
    // A rename is followed by a record holding the old name.
    if (renamed) renamed = false
    else if (/^[12u?] /.test(record)) {
      files++
      renamed = record.startsWith('2 ')
    }
  }

  return files
}

async function unsentIn(root: string): Promise<Unsent> {
  const config = await verifyGitConfig(root)
  const hasRemote = [...config.keys()].some((key) => /^remote\..+\.url$/.test(key))
  const commits = (await commitOf(root, 'HEAD'))
    ? Number(await inspectGit(root, 'rev-list', '--count', 'HEAD', '--not', '--remotes'))
    : 0

  return { files: await changedFiles(root), commits, noRemote: !hasRemote }
}

async function childRepositories(folder: string) {
  const roots: string[] = []

  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const child = join(folder, entry.name)

    if (!entry.isDirectory() || !(await gitMarker(child))) continue
    // A partial count would call the rest sent.
    if (roots.length === MAX_REPOSITORIES) throw new Error('Too many repositories')
    roots.push(child)
  }

  return roots
}

/** A folder outside Git answers for the repositories directly inside it. */
async function unsentAt(path: string, deadline: number): Promise<Unsent> {
  const folder = await realpath(path)
  const own = await repository(folder)
  const roots = own ? [folder] : await childRepositories(folder)
  const total = { files: 0, commits: 0, noRemote: roots.length === 0 }

  for (const root of roots) {
    if (Date.now() > deadline) throw new Error('Took too long')
    const { files, commits, noRemote } = await unsentIn(root)

    total.files += files
    total.commits += commits
    total.noRemote ||= noRemote
  }

  return total
}

const MAX_FOLDERS = 5_000
/** An agent keeps a conversation's repositories a few folders under its own. */
const MAX_DEPTH = 5

/** Every repository under an agent's folder; one that cannot be fully read is an error, never "none". */
async function repositoriesUnder(root: string, deadline: number) {
  const roots: string[] = []
  const folders = [{ path: root, depth: 0 }]

  for (const { path, depth } of folders) {
    if (Date.now() > deadline) throw new Error('Took too long')
    if (await gitMarker(path)) {
      if (roots.length === MAX_REPOSITORIES) throw new Error('Too many repositories')
      roots.push(path)
      continue
    }
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.'))
        continue
      if (depth === MAX_DEPTH || folders.length === MAX_FOLDERS) throw new Error('Too many folders')
      folders.push({ path: join(path, entry.name), depth: depth + 1 })
    }
  }

  return roots
}

async function unsentUnder(root: string, deadline: number): Promise<Unsent> {
  const total = { files: 0, commits: 0, noRemote: false }

  for (const repo of await repositoriesUnder(await realpath(root), deadline)) {
    if (Date.now() > deadline) throw new Error('Took too long')
    const { files, commits, noRemote } = await unsentIn(repo)

    total.files += files
    total.commits += commits
    total.noRemote ||= noRemote
  }

  return total
}

async function replyWithin(
  count: (deadline: number) => Promise<Unsent>,
  timeoutMs: number,
): Promise<string> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Took too long')), timeoutMs)
  })

  try {
    const unsent = await Promise.race([count(Date.now() + timeoutMs), late])

    return JSON.stringify({ unsent })
  } catch {
    return JSON.stringify({ error: 'unsent_failed' })
  } finally {
    clearTimeout(timer)
  }
}

export async function unsentChangesReply(path: unknown, timeoutMs = TIMEOUT_MS): Promise<string> {
  if (!isFolderPath(path)) return JSON.stringify({ error: 'invalid_path' })

  return replyWithin((deadline) => unsentAt(path, deadline), timeoutMs)
}

/** Before this computer is deleted: the same count over every repository an agent has here. */
export const unsentInAgentReply = (workspace: string, timeoutMs = TIMEOUT_MS): Promise<string> =>
  replyWithin((deadline) => unsentUnder(workspace, deadline), timeoutMs)
