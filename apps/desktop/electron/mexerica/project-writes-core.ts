// The changes an Agent prepared for one request, what the person's yes saves of them, and bringing
// what was saved into the person's own folder (MEP-2716). Nothing here runs anything of a repository:
// no hook, no filter, no install. The folder is written only on that last, separate yes.
import { lstat, readdir, readFile, realpath, rm } from 'node:fs/promises'
import path from 'node:path'

import {
  readOrigins,
  saveStaged,
  stagedChanges,
  warningsOf,
  writeOrigins,
} from '../../../runtime/image/mexerica/project-files/changes.mjs'
import { writablePart } from '../../../runtime/image/mexerica/project-files/names.mjs'
import {
  digestOf,
  fileIn,
  readBases,
  writeInto,
} from '../../../runtime/image/mexerica/project-files/write.mjs'

import { COPIES_DIR, git } from './project-copy-core.ts'

import type {
  BringFile,
  BringRefusal,
  ProjectRequest,
} from '../../shared/mexerica/project-writes.ts'
import type { CopyKey, CopySource } from './project-copy-core.ts'

const STAGING_DIR = 'mexerica-project-staging'
const SAVED_DIR = 'mexerica-project-saved'
const REQUEST = /^[\w-]{1,64}$/u

async function foldersOf(data: string, { owner, teamId, projectId }: CopyKey) {
  const root = await realpath(data)
  const of = (kind: string) => path.join(root, kind, owner, teamId, projectId)

  return { base: of(COPIES_DIR), saved: of(SAVED_DIR), staging: of(STAGING_DIR) }
}

async function requestFolders(data: string, key: CopyKey, messageId: string) {
  if (!REQUEST.test(messageId)) throw new Error('Invalid id')
  const folders = await foldersOf(data, key)

  return { ...folders, staging: path.join(folders.staging, messageId) }
}

/** Listing a request closes it: what is shown is all that can be saved. */
export async function listWrites(data: string, key: CopyKey, messageIds: string[]) {
  const found: ProjectRequest[] = []

  for (const messageId of messageIds.filter((id) => REQUEST.test(id))) {
    const folders = await requestFolders(data, key, messageId)

    // A turn that prepared nothing leaves only its empty folder behind.
    if (!Object.keys(readBases(folders.staging)).length) {
      await rm(folders.staging, { recursive: true, force: true })
      continue
    }
    const changes = stagedChanges(folders).map(({ ticked: _, ...change }) => change)

    found.push({ messageId, changes })
  }

  return found
}

export async function saveWrites(
  data: string,
  key: CopyKey,
  messageId: string,
  chosen: { key: string; shown: string | null; original: string | null }[],
) {
  return saveStaged(await requestFolders(data, key, messageId), chosen)
}

export async function refuseWrites(data: string, key: CopyKey, messageId: string) {
  await rm((await requestFolders(data, key, messageId)).staging, { recursive: true, force: true })
}

/** Where the saved files are, to be looked at; null before any. */
export async function savedFolder(data: string, key: CopyKey) {
  const { saved } = await foldersOf(data, key)

  return (await lstat(saved).catch(() => null))?.isDirectory() ? saved : null
}

const plain = (text: string) => text.replaceAll('\r\n', '\n')

/** What the last commit and the index hold at this name; throws when it is not a plain file. */
async function recorded(root: string, name: string) {
  const line = async (args: string[]) =>
    (await git(root, ['--literal-pathspecs', ...args, '--', name]))
      .toString('utf8')
      .split('\0')
      .filter(Boolean)
  const head = (await line(['ls-tree', '-z', 'HEAD']))[0]?.split(/[ \t]/u) ?? []
  const index = (await line(['ls-files', '-s', '-z'])).map((one) => one.split(/[ \t]/u))
  const [mode, , sha] = head
  const regular = (value?: string) => value === '100644' || value === '100755'

  if (mode && !regular(mode)) throw new Error('unsafe')
  if (index.length > 1 || (index[0] && !regular(index[0][0]))) throw new Error('unsafe')

  return {
    head: sha ? (await git(root, ['cat-file', 'blob', sha])).toString('utf8') : null,
    // What was staged and not yet committed is the person's unsaved work too.
    staged: (index[0]?.[1] ?? null) !== (sha ?? null),
  }
}

/** Every folder on the way is a real folder of this repository: no link, no repository inside. */
async function ownWay(root: string, parts: string[]) {
  let folder = root

  for (const part of parts.slice(0, -1)) {
    folder = path.join(folder, part)
    const found = await lstat(folder).catch(() => null)

    if (!found) return true
    if (!found.isDirectory() || (await realpath(folder)) !== folder) return false
    if (await lstat(path.join(folder, '.git')).catch(() => null)) return false
  }

  return true
}

type Origin = { from: string | null; to: string; brought?: string }

type Standing = {
  before: string | null
  refusal?: BringRefusal
  /** The folder already has it; `kept` when the person's history does too. */
  there?: { kept: boolean }
}

/** The person's file as it is now, and why the saved one may not replace it. */
async function standing(
  root: string,
  parts: string[],
  after: string,
  origin: Origin,
): Promise<Standing> {
  const refused = (refusal: BringRefusal, before: string | null = null) => ({ before, refusal })

  if (!parts.every(writablePart) || !(await ownWay(root, parts))) return refused('unsafe')
  let held: string | null
  let record: Awaited<ReturnType<typeof recorded>>

  try {
    held = fileIn(root, parts)
    record = await recorded(root, parts.join('/'))
  } catch {
    return refused('unsafe')
  }
  const { head, staged } = record

  if (held !== null && plain(held) === plain(after))
    return { before: held, there: { kept: head !== null && plain(head) === plain(after) } }
  if (digestOf(after) !== origin.to) return refused('swapped', held)
  if (staged || (held === null ? head !== null : head === null || plain(held) !== plain(head)))
    return refused('unsaved', held)
  const was = head === null ? null : digestOf(head)

  if (was !== origin.from && was !== (origin.brought ?? origin.from))
    return refused('changed', held)

  return { before: held }
}

const filesOf = async (folder: string) =>
  (await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))

/** The saved files the person's folders do not have yet. */
export async function bringList(data: string, key: CopyKey, sources: CopySource[]) {
  const { saved } = await foldersOf(data, key)
  const origins = readOrigins(saved) as Record<string, Origin>
  const files: BringFile[] = []

  for (const name of await filesOf(saved)) {
    const parts = name.split(path.sep)
    const id = parts.join('/')
    const origin = origins[id]
    const source = sources.find((one) => one.name === parts[0])

    if (!origin || !source || parts.length < 2) continue
    const after = fileIn(saved, parts)!
    const now = await standing(source.path, parts.slice(1), after, origin)

    if (now.there) {
      // Once the person keeps it in their own history, the copy of the commit has it.
      if (now.there.kept) await rm(path.join(saved, ...parts))
      continue
    }
    files.push({
      key: id,
      before: now.before,
      after,
      shown: digestOf(after),
      warnings: warningsOf(id, now.before, after),
      ...(now.refusal ? { refusal: now.refusal } : {}),
    })
  }

  return files
}

/** Writes the chosen files, each checked again now; any the person touched stays as they left it. */
export async function bringFiles(
  data: string,
  key: CopyKey,
  sources: CopySource[],
  chosen: { key: string; shown: string }[],
) {
  const listed = new Map((await bringList(data, key, sources)).map((one) => [one.key, one]))
  const { saved } = await foldersOf(data, key)
  const brought: string[] = []
  const kept: string[] = []

  for (const { key: id, shown } of chosen) {
    const file = listed.get(id)

    if (!file || file.refusal || file.shown !== shown) {
      kept.push(id)
      continue
    }
    const [repo, ...parts] = id.split('/')
    const root = sources.find((one) => one.name === repo)!.path
    const held = await readFile(path.join(root, ...parts), 'utf8').catch(() => '')

    writeInto(
      root,
      parts,
      held.includes('\r\n') ? plain(file.after).replaceAll('\n', '\r\n') : file.after,
    )
    const origins = readOrigins(saved) as Record<string, Origin>

    origins[id] = { ...origins[id], brought: digestOf(file.after) }
    writeOrigins(saved, origins)
    brought.push(id)
  }

  return { brought, kept }
}
