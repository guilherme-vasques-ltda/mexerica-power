import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import {
  CREDENTIAL_NAME,
  MAX_CREDENTIAL_VALUE,
  MAX_CREDENTIALS,
  parseCredentialMeta,
} from '../../../shared/mexerica/agent-credentials.ts'

import type { CredentialInput, CredentialMeta } from '../../../shared/mexerica/agent-credentials.ts'
import type { KeyStore } from '../../main/mexerica/compatible-connection.ts'

const FILE = 'agent-credentials.json'

type Bound = { meta: CredentialMeta; value: string }

/** The credential store's account for one name: apart from every provider key's. */
export const credentialAccount = (name: string) => `agent-credential-v1.${name}`

const sameRules = (left: CredentialMeta, right: CredentialMeta) =>
  JSON.stringify(left) === JSON.stringify(right)

/**
 * The credentials the person authorized. The credential store's item holds the value together
 * with the rules it was authorized under (destination, scope, state): that binding is what the
 * counter trusts. The file of rules only feeds the app's list, and a request is refused when
 * the file and the binding differ. No method here returns a value except `readBound`, which
 * only the counter calls, at the moment of a request.
 */
export function createCredentialStore(dir: () => string, keys: KeyStore) {
  const file = () => path.join(dir(), FILE)
  const list = (): CredentialMeta[] => {
    try {
      const saved = JSON.parse(readFileSync(file(), 'utf8')) as unknown[]

      return saved.flatMap((entry) => {
        try {
          return [parseCredentialMeta(entry)]
        } catch {
          return []
        }
      })
    } catch {
      return []
    }
  }
  const write = (items: CredentialMeta[]) => {
    mkdirSync(dir(), { recursive: true, mode: 0o700 })
    const temp = `${file()}.${randomUUID()}.tmp`

    try {
      writeFileSync(temp, `${JSON.stringify(items, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
      renameSync(temp, file())
    } finally {
      rmSync(temp, { force: true })
    }
  }
  const readItem = async (name: string): Promise<Bound | null> => {
    if (!CREDENTIAL_NAME.test(name)) return null
    try {
      const raw = await keys.get(credentialAccount(name))
      const { value, ...rules } = JSON.parse(raw ?? '') as Record<string, unknown>

      if (typeof value !== 'string' || !value) return null

      return { meta: parseCredentialMeta(rules), value }
    } catch {
      return null
    }
  }
  const writeItem = (meta: CredentialMeta, value: string) =>
    keys.set(credentialAccount(meta.name), JSON.stringify({ ...meta, value }))

  let queue: Promise<unknown> = Promise.resolve()
  /** One change at a time, each reading the state the one before left. */
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task)

    queue = run.catch(() => undefined)

    return run
  }

  return {
    list,
    find: (name: string) => list().find((item) => item.name === name),
    /** Saves the rules, and the value when one is given; a rule change alone keeps the value. */
    save: (input: CredentialInput): Promise<void> =>
      serial(async () => {
        const items = list()
        const previous = await readItem(input.name)
        const meta = parseCredentialMeta(input, previous?.meta.active ?? true)
        const typed = typeof input.value === 'string' ? input.value.trim() : ''

        if (!items.some((item) => item.name === meta.name) && items.length >= MAX_CREDENTIALS)
          throw new Error('Too many credentials.')
        if (typed && (!/^\S{8,}$/u.test(typed) || typed.length > MAX_CREDENTIAL_VALUE))
          throw new Error('Paste the whole key.')
        const value = typed || previous?.value

        if (!value) throw new Error('Enter the key.')
        await writeItem(meta, value)
        write([...items.filter((item) => item.name !== meta.name), meta])
      }),
    setActive: (name: string, active: boolean): Promise<void> =>
      serial(async () => {
        const bound = await readItem(name)

        if (!bound) throw new Error('Credential not found.')
        const meta = { ...bound.meta, active }

        await writeItem(meta, bound.value)
        write([...list().filter((item) => item.name !== name), meta])
      }),
    /** Removes the value first: one the store will not delete keeps the entry listed. */
    remove: (name: string): Promise<void> =>
      serial(async () => {
        if (!CREDENTIAL_NAME.test(name)) throw new Error('Credential not found.')
        await keys.delete(credentialAccount(name))
        write(list().filter((item) => item.name !== name))
      }),
    /**
     * The rules and the current value, read afresh each time so a new one counts from the next
     * request. Null when there is none, or when the file of rules no longer matches the binding.
     */
    async readBound(name: string): Promise<Bound | null> {
      const bound = await readItem(name)
      const listed = list().find((item) => item.name === name)

      return bound && listed && sameRules(bound.meta, listed) ? bound : null
    },
  }
}

export type CredentialStore = ReturnType<typeof createCredentialStore>
