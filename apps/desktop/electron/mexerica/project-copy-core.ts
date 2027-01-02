// The project's own copy on this computer for its shared conversation (MEP-2716): only what git
// tracks at the last commit, as plain files. No .git, no link, no submodule, no uncommitted file, and
// no filter or hook of the repository runs. The person's folder is only ever read.
import { execFile } from 'node:child_process'
import { mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { plainPart } from '../../../runtime/image/mexerica/project-files/names.mjs'
import { sanitizedGitEnv } from '../project-memory/sources-git.ts'
import { gitArgs } from '../project-workspaces/git.ts'

export const COPIES_DIR = 'mexerica-project-copies'
const HEADS = '.mexerica-heads.json'
const MAX_FILE = 2_000_000
const MAX_FILES = 20_000
const BATCH = 200

export type CopyKey = { owner: string; teamId: string; projectId: string }
export type CopySource = { name: string; path: string }

const ID = /^[\w-]{1,64}$/u

const copyFolder = (data: string, { owner, teamId, projectId }: CopyKey) =>
  path.join(data, COPIES_DIR, owner, teamId, projectId)

export async function git(root: string, args: string[], input?: string): Promise<Buffer> {
  const full = await gitArgs(root, args)

  return new Promise((resolve, reject) => {
    const child = execFile(
      // Match the existing Git executor. PATH comes from Electron, and the folder is passed via -C.
      // eslint-disable-next-line sonarjs/no-os-command-from-path
      'git',
      full,
      {
        encoding: 'buffer',
        maxBuffer: 2 * BATCH * MAX_FILE,
        timeout: 60_000,
        windowsHide: true,
        // A partial clone never reaches the network for a file it does not have.
        env: { ...sanitizedGitEnv(), GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
      },
      (error, stdout) => {
        if (error) reject(new Error('Git failed', { cause: error }))
        else resolve(stdout)
      },
    )

    // Git may end before taking its input, which alone would fail the app with EPIPE: its exit says it.
    child.stdin?.on('error', () => {})
    if (input === undefined) child.stdin?.end()
    else child.stdin?.end(input)
  })
}

type Tracked = { sha: string; parts: string[] }

/** The regular files of the last commit that the copy may hold. */
async function tracked(root: string): Promise<Tracked[]> {
  const listed = (await git(root, ['ls-tree', '-r', '-l', '-z', 'HEAD'])).toString('utf8')

  return listed.split('\0').flatMap((entry) => {
    const tab = entry.indexOf('\t')
    const [mode, type, sha, size] = entry.slice(0, tab).split(/ +/u)
    const parts = entry.slice(tab + 1).split('/')

    return (mode === '100644' || mode === '100755') &&
      type === 'blob' &&
      sha &&
      Number(size) <= MAX_FILE &&
      parts.every(plainPart)
      ? [{ sha, parts }]
      : []
  })
}

async function writeBlobs(root: string, files: Tracked[], target: string) {
  const out = await git(root, ['cat-file', '--batch'], files.map((one) => one.sha).join('\n'))
  let at = 0

  for (const { parts } of files) {
    const end = out.indexOf(10, at)
    const size = Number(out.subarray(at, end).toString('utf8').split(' ')[2])

    if (end < 0 || !Number.isInteger(size)) throw new Error('A file of the project is missing')
    const file = path.join(target, ...parts)

    await mkdir(path.dirname(file), { recursive: true })
    // Two names that differ only in case are one file on some computers: the first stays.
    await writeFile(file, out.subarray(end + 1, end + 1 + size), { flag: 'wx' }).catch(
      (error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      },
    )
    at = end + 1 + size + 1
  }
}

const headOf = async (root: string) =>
  (await git(root, ['rev-parse', 'HEAD'])).toString('utf8').trim()

/** Every account's copy of one project here: none can be trusted after a failed refresh. */
export async function dropCopies(data: string, teamId: string, projectId: string) {
  if (!ID.test(teamId) || !ID.test(projectId)) return
  const base = path.join(data, COPIES_DIR)

  for (const owner of await readdir(base).catch(missing))
    await rm(path.join(base, owner, teamId, projectId), { recursive: true, force: true })
}

const missing = (error: unknown): string[] => {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
  throw error
}

/**
 * Makes the copy what those repositories have committed now; with none, there is no copy. A copy
 * that cannot be made current is removed, never left as it was.
 */
export async function refreshCopy(data: string, key: CopyKey, sources: CopySource[]) {
  const folder = copyFolder(await realpath(data), key)

  try {
    await build(folder, sources)
  } catch (error) {
    await rm(folder, { recursive: true, force: true })
    await rm(`${folder}.next`, { recursive: true, force: true })
    throw error
  }
}

async function build(folder: string, sources: CopySource[]) {
  const repos = sources.filter((one) => plainPart(one.name))

  if (!repos.length) return rm(folder, { recursive: true, force: true })
  const heads = JSON.stringify(
    await Promise.all(repos.map(async (one) => [one.name, one.path, await headOf(one.path)])),
  )
  const kept = await readFile(path.join(folder, HEADS), 'utf8').catch(() => '')

  if (kept === heads && (await readdir(folder)).length === repos.length + 1) return
  const next = `${folder}.next`

  // Gone before anything new is read: from here on there is the new copy or none.
  await rm(folder, { recursive: true, force: true })
  await rm(next, { recursive: true, force: true })
  await mkdir(next, { recursive: true, mode: 0o700 })
  for (const repo of repos) {
    const files = await tracked(repo.path)
    const target = path.join(next, repo.name)

    if (files.length > MAX_FILES) continue
    await mkdir(target)
    for (let from = 0; from < files.length; from += BATCH)
      await writeBlobs(repo.path, files.slice(from, from + BATCH), target)
  }
  await writeFile(path.join(next, HEADS), heads)
  await rename(next, folder)
}
