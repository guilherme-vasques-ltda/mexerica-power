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

/** The credential store's account for one name: apart from every provider key's. */
export const credentialAccount = (name: string) => `agent-credential-v1.${name}`

/**
 * The credentials the person authorized: metadata in a file only its owner reads, each value in
 * the computer's credential store. No method here returns a value except `read`, which only the
 * broker calls, at the moment of a request.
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

  return {
    list,
    find: (name: string) => list().find((item) => item.name === name),
    /** Saves the rules, and the value first when one is given; a rule change alone keeps it. */
    async save(input: CredentialInput): Promise<void> {
      const items = list()
      const previous = items.find((item) => item.name === input.name)
      const meta = parseCredentialMeta(input, previous?.active ?? true)
      const value = typeof input.value === 'string' ? input.value.trim() : ''

      if (!previous && items.length >= MAX_CREDENTIALS) throw new Error('Too many credentials.')
      if (value) {
        if (!/^\S{8,}$/u.test(value) || value.length > MAX_CREDENTIAL_VALUE)
          throw new Error('Paste the whole key.')
        await keys.set(credentialAccount(meta.name), value)
      } else if (!previous || !(await keys.get(credentialAccount(meta.name)).catch(() => null))) {
        throw new Error('Enter the key.')
      }
      write([...items.filter((item) => item.name !== meta.name), meta])
    },
    setActive(name: string, active: boolean): void {
      const items = list()

      if (!items.some((item) => item.name === name)) throw new Error('Credential not found.')
      write(items.map((item) => (item.name === name ? { ...item, active } : item)))
    },
    /** Removes the value first: one the store will not delete keeps the entry listed. */
    async remove(name: string): Promise<void> {
      if (!CREDENTIAL_NAME.test(name)) throw new Error('Credential not found.')
      await keys.delete(credentialAccount(name))
      write(list().filter((item) => item.name !== name))
    },
    /** The current value, read afresh each time so a new one counts from the next request. */
    read: (name: string) => keys.get(credentialAccount(name)),
  }
}

export type CredentialStore = ReturnType<typeof createCredentialStore>
