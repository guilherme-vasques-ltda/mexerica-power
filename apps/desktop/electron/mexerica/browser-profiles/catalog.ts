import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

import type {
  BrowserProfile,
  BrowserProfileKind,
} from '../../../shared/mexerica/browser-profiles.ts'

type Click = { key: string; attempt: string }
type Entry = BrowserProfile & { owner: string; bot?: string; pending?: Click[] }
export const scopeKey = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
export const partitionOf = (p: BrowserProfile) =>
  p.kind === 'legacy'
    ? 'persist:browser'
    : (p.kind === 'temporary' ? '' : 'persist:') + 'mex-browser-' + p.id

/** Only the main process creates partition names. Owner keys include backend, account and team. */
export class Catalog {
  private rows: Entry[]
  constructor(privatePath: string) {
    this.file = privatePath
    this.rows = existsSync(this.file)
      ? (JSON.parse(readFileSync(this.file, 'utf8')) as Entry[])
      : []
    if (!Array.isArray(this.rows) || this.rows.some((row) => !/^[\da-f-]{36}$/u.test(row.id)))
      throw new Error('Invalid browser profiles')
  }
  private readonly file: string

  private store(next: Entry[]) {
    const temp = this.file + '.tmp'

    writeFileSync(temp, JSON.stringify(next.filter((row) => row.kind !== 'temporary')), {
      mode: 0o600,
    })
    renameSync(temp, this.file)
    this.rows = next
  }
  list(owner: string) {
    return this.rows.filter((row) => row.owner === owner)
  }
  get(owner: string, id: string) {
    const row = this.list(owner).find((p) => p.id === id)

    if (!row) throw new Error('Select a browser profile')

    return row
  }
  available() {
    return !this.rows.some((row) => row.kind === 'legacy')
  }
  private name(input: string) {
    const name = input.trim().replace(/\s+/gu, ' ')

    if (!name || name.length > 60) throw new Error('Invalid profile name')

    return name
  }
  create(owner: string, kind: BrowserProfileKind, name = '', bot?: string) {
    if (kind === 'legacy' && !this.available()) throw new Error('Profile in use')
    const entry = {
      id: randomUUID(),
      owner,
      kind,
      name: kind === 'work' ? this.name(name) : '',
      bot,
    }

    this.store([...this.rows, entry])

    return entry
  }
  personal(owner: string) {
    return this.list(owner).find((row) => row.kind === 'personal') ?? this.create(owner, 'personal')
  }
  agent(owner: string, key: string) {
    return (
      this.list(owner).find((row) => row.kind === 'bot' && row.bot === key) ??
      this.create(owner, 'bot', '', key)
    )
  }
  /** Remember an unresolved click before dispatch. Never save its site, text or form values.
   * A second tab approving the same action invalidates the earlier open prompt. */
  clicks(owner: string, id: string) {
    let last: Click | undefined
    const read = () => this.get(owner, id).pending ?? []
    const save = (pending: Click[]) => {
      const entry = this.get(owner, id)

      if (entry.kind !== 'bot') throw new Error('Private Bot profile')

      this.store(this.rows.map((row) => (row === entry ? { ...row, pending } : row)))
    }

    return {
      prepare: (description: string) => {
        const key = scopeKey(id, description)
        const find = () => read().find((item) => item.key === key)
        const prior = find()

        return {
          repeat: !!prior,
          commit: () => {
            if (prior !== find()) return false
            const click = { key, attempt: randomUUID() }

            save([
              ...read()
                .filter((item) => item !== prior)
                .slice(-31),
              click,
            ])
            last = click

            return true
          },
        }
      },
      verified: () => {
        if (!last) return
        save(read().filter((item) => item.attempt !== last?.attempt))
        last = undefined
      },
    }
  }

  rename(owner: string, id: string, name: string) {
    const old = this.get(owner, id)
    const entry = { ...old, name: this.name(name) }

    if (old.kind === 'temporary') throw new Error('Temporary profile')
    this.store(this.rows.map((row) => (row === old ? entry : row)))

    return entry
  }
  remove(owner: string, id: string) {
    const old = this.get(owner, id)

    if (old.kind === 'legacy' || old.kind === 'personal') throw new Error('Default profile')
    this.store(this.rows.filter((row) => row !== old))
  }
}
