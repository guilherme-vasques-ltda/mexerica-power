// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

export function missingFile(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

export class JsonStore<T> {
  private readonly file: string
  private readonly empty: () => T
  private readonly validate: (value: unknown) => value is T
  private readonly onCorrupt?: () => T
  constructor(
    file: string,
    empty: () => T,
    validate: (value: unknown) => value is T,
    onCorrupt?: () => T,
  ) {
    this.file = file
    this.empty = empty
    this.validate = validate
    this.onCorrupt = onCorrupt
  }

  read() {
    return this.load().data
  }

  readIntact() {
    const { data, corrupt } = this.load()

    if (corrupt !== undefined)
      throw new Error(
        'Project settings are damaged. Authorize the project folder again to recover.',
      )

    return data
  }

  private load(): { data: T; corrupt?: string } {
    let source: string

    try {
      const stat = lstatSync(this.file)

      if (!stat.isFile() || stat.size > 8 * 1024 * 1024 || realpathSync(this.file) !== this.file)
        throw new Error('Invalid project settings file')
      source = readFileSync(this.file, 'utf8')
    } catch (error) {
      if (missingFile(error)) return { data: this.empty() }
      throw error
    }
    let value: unknown

    try {
      value = JSON.parse(source)
    } catch (error) {
      if (!(error instanceof SyntaxError) || !this.onCorrupt) throw error

      return { data: this.onCorrupt(), corrupt: source }
    }

    if (!this.validate(value)) throw new Error('Invalid project settings format')

    return { data: value }
  }

  update(change: (data: T) => void) {
    const { data, corrupt } = this.load()

    change(data)
    const directory = path.dirname(this.file)

    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (realpathSync(directory) !== directory) throw new Error('Unexpected settings directory')
    if (corrupt !== undefined)
      writeFileSync(`${this.file}.corrupt-${randomUUID()}`, corrupt, { flag: 'wx', mode: 0o600 })
    const temporary = `${this.file}.${randomUUID()}`

    writeFileSync(temporary, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
    try {
      renameSync(temporary, this.file)
    } catch (error) {
      unlinkSync(temporary)
      throw error
    }
  }
}

export class Serial {
  private readonly pending = new Map<string, Promise<unknown>>()

  async run<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const next = (this.pending.get(key) ?? Promise.resolve()).then(operation, operation)

    this.pending.set(key, next)
    try {
      return await next
    } finally {
      if (this.pending.get(key) === next) this.pending.delete(key)
    }
  }
}

export function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

export class RecentReads<T> {
  private readonly entries = new Map<string, { expires: number; pending: Promise<T> }>()
  private readonly now: () => number

  constructor(now = Date.now) {
    this.now = now
  }

  read(key: string, load: () => Promise<T>) {
    const cached = this.entries.get(key)

    if (cached && cached.expires > this.now()) return cached.pending
    this.entries.delete(key)
    if (this.entries.size >= 64) {
      const oldest = this.entries.keys().next().value

      if (oldest !== undefined) this.entries.delete(oldest)
    }
    const entry = { expires: Infinity, pending: load() }

    this.entries.set(key, entry)
    void entry.pending.then(
      () => {
        entry.expires = this.now() + 2000
      },
      () => {
        if (this.entries.get(key) === entry) this.entries.delete(key)
      },
    )

    return entry.pending
  }
}
