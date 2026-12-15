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
  constructor(file: string, empty: () => T, validate: (value: unknown) => value is T) {
    this.file = file
    this.empty = empty
    this.validate = validate
  }

  read(): T {
    let source: string

    try {
      const stat = lstatSync(this.file)

      if (!stat.isFile() || stat.size > 8 * 1024 * 1024 || realpathSync(this.file) !== this.file)
        throw new Error('Invalid project settings file')
      source = readFileSync(this.file, 'utf8')
    } catch (error) {
      if (missingFile(error)) return this.empty()
      throw error
    }
    const value: unknown = JSON.parse(source)

    if (!this.validate(value)) throw new Error('Invalid project settings format')

    return value
  }

  update(change: (data: T) => void) {
    const data = this.read()

    change(data)
    const directory = path.dirname(this.file)

    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (realpathSync(directory) !== directory) throw new Error('Unexpected settings directory')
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
