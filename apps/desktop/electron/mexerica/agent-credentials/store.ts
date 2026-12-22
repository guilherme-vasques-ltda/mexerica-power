import { createHash, randomUUID } from 'node:crypto'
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

type Bound = { meta: CredentialMeta; value: string }

const digest = (scope: string) => createHash('sha256').update(scope).digest('hex').slice(0, 24)

/**
 * The credential store's account for one name of one scope (the signed-in user on their
 * server): apart from every provider key's, and apart between accounts. Items and files made
 * before there was a scope have other names and are never read.
 */
export const credentialAccount = (scope: string, name: string) =>
  `agent-credential-v2.${digest(scope)}.${name}`

/** The one account on one server the app is signed in to, or null when there is none. */
export type ScopeSource = () => string | null

const sameRules = (left: CredentialMeta, right: CredentialMeta) =>
  JSON.stringify(left) === JSON.stringify(right)

/**
 * The credentials the person authorized, bound to the account and server they were authorized
 * on: with no scope, or another one, nothing is listed, changed, removed or served. The credential store's item holds the value together
 * with the rules it was authorized under (destination, scope, state): that binding is what the
 * counter trusts. The file of rules only feeds the app's list, and a request is refused when
 * the file and the binding differ. No method here returns a value except `readBound`, which
 * only the counter calls, at the moment of a request.
 */
export function createCredentialStore(dir: () => string, keys: KeyStore, scopeOf: ScopeSource) {
  const required = (): string => {
    const scope = scopeOf()

    if (!scope) throw new Error('Sign in first.')

    return scope
  }
  const file = (scope: string) => path.join(dir(), `agent-credentials.${digest(scope)}.json`)
  const listFor = (scope: string): CredentialMeta[] => {
    try {
      const saved = JSON.parse(readFileSync(file(scope), 'utf8')) as {
        scope?: unknown
        items?: unknown[]
      }

      if (saved.scope !== scope || !Array.isArray(saved.items)) return []

      return saved.items.flatMap((entry) => {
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
  const list = (): CredentialMeta[] => {
    const scope = scopeOf()

    return scope ? listFor(scope) : []
  }
  const write = (scope: string, items: CredentialMeta[]) => {
    mkdirSync(dir(), { recursive: true, mode: 0o700 })
    const temp = `${file(scope)}.${randomUUID()}.tmp`

    try {
      writeFileSync(temp, `${JSON.stringify({ scope, items }, null, 2)}\n`, {
        mode: 0o600,
        flag: 'wx',
      })
      renameSync(temp, file(scope))
    } finally {
      rmSync(temp, { force: true })
    }
  }
  const readItem = async (scope: string, name: string): Promise<Bound | null> => {
    if (!CREDENTIAL_NAME.test(name)) return null
    try {
      const raw = await keys.get(credentialAccount(scope, name))
      const { value, scope: bound, ...rules } = JSON.parse(raw ?? '') as Record<string, unknown>

      if (typeof value !== 'string' || !value || bound !== scope) return null

      return { meta: parseCredentialMeta(rules), value }
    } catch {
      return null
    }
  }
  const writeItem = (scope: string, meta: CredentialMeta, value: string) =>
    keys.set(credentialAccount(scope, meta.name), JSON.stringify({ ...meta, value, scope }))

  let queue: Promise<unknown> = Promise.resolve()
  /** One change at a time, each reading the state the one before left. */
  const serial = <T>(task: (scope: string) => Promise<T>): Promise<T> => {
    const asked = scopeOf()
    const step = () => {
      const scope = required()

      if (scope !== asked) throw new Error('Sign in first.')

      return task(scope)
    }
    const run = queue.then(step, step)

    queue = run.catch(() => undefined)

    return run
  }

  return {
    list,
    scope: scopeOf,
    find: (name: string) => list().find((item) => item.name === name),
    /** Saves the rules, and the value when one is given; a rule change alone keeps the value. */
    save: (input: CredentialInput): Promise<void> =>
      serial(async (scope) => {
        const items = listFor(scope)
        const previous = await readItem(scope, input.name)
        const meta = parseCredentialMeta(input, previous?.meta.active ?? true)
        const typed = typeof input.value === 'string' ? input.value.trim() : ''

        if (!items.some((item) => item.name === meta.name) && items.length >= MAX_CREDENTIALS)
          throw new Error('Too many credentials.')
        if (typed && (!/^\S{8,}$/u.test(typed) || typed.length > MAX_CREDENTIAL_VALUE))
          throw new Error('Paste the whole key.')
        const value = typed || previous?.value

        if (!value) throw new Error('Enter the key.')
        await writeItem(scope, meta, value)
        write(scope, [...items.filter((item) => item.name !== meta.name), meta])
      }),
    setActive: (name: string, active: boolean): Promise<void> =>
      serial(async (scope) => {
        const bound = await readItem(scope, name)

        if (!bound) throw new Error('Credential not found.')
        const meta = { ...bound.meta, active }

        await writeItem(scope, meta, bound.value)
        write(scope, [...listFor(scope).filter((item) => item.name !== name), meta])
      }),
    /** Removes the value first: one the store will not delete keeps the entry listed. */
    remove: (name: string): Promise<void> =>
      serial(async (scope) => {
        if (!CREDENTIAL_NAME.test(name)) throw new Error('Credential not found.')
        await keys.delete(credentialAccount(scope, name))
        write(
          scope,
          listFor(scope).filter((item) => item.name !== name),
        )
      }),
    /**
     * The rules and the current value, read afresh each time so a new one counts from the next
     * request. Null when there is none, or when the file of rules no longer matches the binding.
     */
    async readBound(name: string): Promise<Bound | null> {
      const scope = scopeOf()

      if (!scope) return null
      const bound = await readItem(scope, name)
      const listed = listFor(scope).find((item) => item.name === name)

      return bound && listed && sameRules(bound.meta, listed) ? bound : null
    },
  }
}

export type CredentialStore = ReturnType<typeof createCredentialStore>
