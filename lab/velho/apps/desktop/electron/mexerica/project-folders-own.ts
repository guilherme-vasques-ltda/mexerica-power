// The list in use is the app's own, kept in memory and put back in the file before each message.
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { missingFile } from '../project-workspaces/store.ts'

import { isPickedFolders } from './project-folders-core.ts'

import type { PickedFolders } from './project-folders-core.ts'
import type { LinkedRepo } from './project-repos/linked.ts'

export type Vault = { seal: (value: string) => Buffer; open: (bytes: Buffer) => string }

const digest = ({ folders, repos = [], finds }: PickedFolders) =>
  createHash('sha256')
    .update(JSON.stringify([folders, repos, ...(finds ? ['finds'] : [])]))
    .digest('hex')

/** What a file holds: nothing when there is none, and no content of the app's when it cannot be read. */
function contentOf(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    return missingFile(error) ? undefined : ''
  }
}

/** Replaces a file whole, and a link or a folder put in its place. */
function replaceFile(file: string, content: string) {
  const scratch = `${file}.${randomUUID()}`

  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(scratch, content, { flag: 'wx', mode: 0o600 })
    try {
      renameSync(scratch, file)
    } catch {
      rmSync(file, { recursive: true, force: true })
      renameSync(scratch, file)
    }
  } finally {
    rmSync(scratch, { force: true })
  }
}

/** Leaves the file as the app means it, with no file when there is nothing to say. */
export function keepFile(file: string, content: string | undefined) {
  if (contentOf(file) === content) return
  if (content === undefined) rmSync(file, { recursive: true, force: true })
  else replaceFile(file, content)
}

function parsed(content: string | undefined): (PickedFolders & { mark?: unknown }) | undefined {
  try {
    const value: unknown = JSON.parse(content ?? '')

    return isPickedFolders(value) ? value : undefined
  } catch {
    return undefined
  }
}

/** Whether the app itself wrote this: undefined when the file does not say. */
function ours(saved: PickedFolders & { mark?: unknown }, vault: Vault | undefined) {
  if (typeof saved.mark !== 'string' || !vault) return undefined
  try {
    return vault.open(Buffer.from(saved.mark, 'base64')) === digest(saved)
  } catch {
    return false
  }
}

export class OwnFolders {
  private readonly file: string
  private readonly vault: () => Vault | undefined
  private known: PickedFolders | undefined
  /** The file as the app left it. */
  private left: string | undefined
  /** The links the file shows while it leaves out others the app knows. */
  private shown: LinkedRepo[] | undefined

  constructor(file: string, vault: () => Vault | undefined) {
    this.file = file
    this.vault = vault
  }

  read(): PickedFolders {
    return structuredClone(this.load())
  }

  update(change: (data: PickedFolders) => void) {
    const next = this.read()

    change(next)
    this.write(next)
  }

  /**
   * Puts the app's own list back where the Agents' programs read it, with only the links `stands`
   * answers for. The others stay known, and out of the file.
   */
  restore(stands: (link: LinkedRepo) => boolean = () => true) {
    const known = this.load()
    const repos = known.repos?.filter(stands)
    const held = (known.repos?.length ?? 0) - (repos?.length ?? 0)

    if (contentOf(this.file) === this.left && held === 0 && !this.shown) return
    this.leave(held > 0 ? { ...known, repos } : known)
    this.shown = held > 0 ? repos : undefined
  }

  /** Notes that a file of finds was left; a link held out of the file stays out. */
  noteFinds() {
    const known = this.load()

    if (known.finds) return
    const next = { ...known, finds: true as const }

    this.leave(this.shown ? { ...next, repos: this.shown } : next)
    this.known = next
  }

  private load(): PickedFolders {
    if (this.known) return this.known
    const content = contentOf(this.file)
    const saved = parsed(content)
    const written = saved && ours(saved, this.vault())

    this.left = written ? content : undefined
    this.known = {
      // Picked before the file said who wrote it: they stand. Changed by another: picked again.
      folders: (saved?.folders ?? []).map((item) =>
        written === false ? { ...item, identity: '' } : item,
      ),
      ...(written && saved?.repos ? { repos: saved.repos } : {}),
      ...(written && saved?.finds ? { finds: true } : {}),
    }

    return this.known
  }

  private write(data: PickedFolders) {
    this.leave(data)
    this.known = data
    this.shown = undefined
  }

  private leave(data: PickedFolders) {
    const { folders, repos, finds } = data
    let mark: string | undefined

    try {
      mark = this.vault()?.seal(digest(data)).toString('base64')
    } catch {
      // As with no vault: the links last while the app is open.
    }
    const content = JSON.stringify({
      folders,
      ...(repos && { repos }),
      ...(finds && { finds }),
      ...(mark && { mark }),
    })

    replaceFile(this.file, content)
    this.left = content
  }
}
