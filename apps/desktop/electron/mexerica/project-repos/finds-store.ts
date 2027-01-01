// What the app remembers to find a repository's folder by itself (MEP-2944): the clones it finished, and
// the repositories a person said no to. As with the list of picked folders, only what the app itself
// wrote counts; a file it cannot vouch for finds nothing.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { missingFile } from '../../project-workspaces/store.ts'
import { keepFile } from '../project-folders-own.ts'

import { sameRepo } from './linked.ts'

import type { Vault } from '../project-folders-own.ts'
import type { RepoKey } from './linked.ts'

/** In the app's own data, never in a project. */
export const PROJECT_FINDS_FILE = 'mexerica-project-finds.json'

export type FinishedClone = {
  owner: string
  teamId: string
  fullName: string
  path: string
  identity: string
}
type Finds = { clones: FinishedClone[]; declined: RepoKey[] }

const MAX = 500

const digest = ({ clones, declined }: Finds) =>
  createHash('sha256')
    .update('mexerica-project-finds\0')
    .update(JSON.stringify([clones, declined]))
    .digest('hex')

const texts = (item: unknown, names: string[]) =>
  names.every((name) => typeof (item as Record<string, unknown> | null)?.[name] === 'string')

function parsed(content: string): (Finds & { mark: string }) | undefined {
  try {
    const { clones, declined, mark } = JSON.parse(content) as Partial<Finds & { mark: string }>

    return Array.isArray(clones) &&
      Array.isArray(declined) &&
      typeof mark === 'string' &&
      clones.every((item) => texts(item, ['owner', 'teamId', 'fullName', 'path', 'identity'])) &&
      declined.every((item) => texts(item, ['owner', 'teamId', 'projectId', 'fullName']))
      ? { clones, declined, mark }
      : undefined
  } catch {
    return undefined
  }
}

/** Where the app notes, out of this file, that it left one. */
export type FindsNote = { left: () => boolean; note: () => void }

export class RepoFinds {
  private readonly file: string
  private readonly vault: () => Vault | undefined
  private readonly beside: FindsNote
  private known: Finds | undefined
  private trusted = true
  private left: string | undefined

  constructor(file: string, vault: () => Vault | undefined, beside: FindsNote) {
    this.file = file
    this.vault = vault
    this.beside = beside
  }

  /** The finished clones, or nothing at all while the file is not the app's. */
  clones(): FinishedClone[] | undefined {
    const { clones } = this.load()

    return this.trusted ? clones : undefined
  }

  declined(key: RepoKey) {
    return this.load().declined.some((item) => sameRepo(item, key))
  }

  cloned(clone: FinishedClone) {
    this.update((data) => {
      data.clones = [...data.clones.filter((item) => item.path !== clone.path), clone].slice(-MAX)
    })
  }

  decline(key: RepoKey) {
    this.update((data) => {
      data.declined = [...data.declined.filter((item) => !sameRepo(item, key)), key].slice(-MAX)
    })
  }

  /** The person located it: the earlier no is over. */
  accept(key: RepoKey) {
    if (this.declined(key))
      this.update((data) => {
        data.declined = data.declined.filter((item) => !sameRepo(item, key))
      })
  }

  /** Puts the app's own file back. */
  restore() {
    this.load()
    if (this.trusted && this.left !== undefined) keepFile(this.file, this.left)
  }

  private load(): Finds {
    if (this.known) return this.known
    this.known = { clones: [], declined: [] }
    let content: string

    try {
      content = readFileSync(this.file, 'utf8')
    } catch (error) {
      // One that was there took the person's no with it: nothing is found by itself any more.
      this.trusted = missingFile(error) && !this.beside.left()

      return this.known
    }
    const saved = parsed(content)

    try {
      this.trusted =
        saved !== undefined &&
        this.vault()?.open(Buffer.from(saved.mark, 'base64')) === digest(saved)
    } catch {
      this.trusted = false
    }
    if (saved && this.trusted) {
      this.known = { clones: saved.clones, declined: saved.declined }
      this.left = content
      this.beside.note()
    }

    return this.known
  }

  private update(change: (data: Finds) => void) {
    const next = structuredClone(this.load())

    change(next)
    this.known = next
    // One the app cannot vouch for stays as it is, so it finds nothing the next time either.
    if (!this.trusted) return
    try {
      const mark = this.vault()?.seal(digest(next)).toString('base64')

      if (mark === undefined) return
      this.left = JSON.stringify({ ...next, mark })
      keepFile(this.file, this.left)
      this.beside.note()
    } catch {
      // It lasts while the app is open.
    }
  }
}
