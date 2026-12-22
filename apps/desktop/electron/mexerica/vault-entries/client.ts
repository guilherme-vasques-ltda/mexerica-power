// The Desktop client of typed Vault entries (MEP-561), in the main process where the device key
// lives. Nothing calls it yet: the Vault screens (fatia 3) do, once the server announces
// vaultEntries. An entry is checked before it is sealed and again after it is opened, so neither
// a bad form nor a newer client's entry is ever written back as something else.
import { signedIn } from '../../account-request.ts'
import { call } from '../../atlas/client.ts'
import { devices, enrolledKey, fail } from '../../vault/vault.ts'
import { confirmedFor } from '../vault-trust.ts'

import { downloadFile, uploadFile, withExtension } from './files.ts'
import { ENTRY_TYPES, ENTRY_VERSION, checkEntry } from './schema.ts'
import { newEntryKey, openPart, sealPart, unwrapEntryKey, wrapEntryKey } from './seal.ts'

import type { SignedIn } from '../../account-request.ts'
import type { Ready } from '../../vault/vault.ts'
import type { Entry, EntryError, EntryType } from './schema.ts'
import type { Bound } from './seal.ts'

type Key = { deviceId: string; wrapped: string }
type Listed = {
  id: string
  revision: number
  summary: string
  keys: Key[]
  rekey?: boolean
  updatedAt: string
}
type Stored = Listed & { body: string }

export type EntryDeps = {
  call: typeof call
  userId: () => Promise<string>
  devices: typeof devices
  /** The listed devices a new key may be wrapped for (MEP-658). */
  confirmed: typeof confirmedFor
  mine: () => Promise<{ deviceId: string; privateKey: Buffer }>
  today: () => string
  newId: () => string
  /** A sealed file's bytes, which `call` (JSON) cannot read. */
  download: (route: string) => Promise<Buffer>
}

const liveDeps: EntryDeps = {
  call,
  userId: async () => {
    const { userId } = await signedIn()

    if (!userId) throw fail('Sign in again to use the vault.')

    return userId
  },
  devices,
  confirmed: confirmedFor,
  mine: enrolledKey,
  today: () => new Date().toLocaleDateString('en-CA'),
  newId: () => crypto.randomUUID(),
  download: async (route) => {
    const { api, token } = await signedIn()
    const response = await fetch(`${api}${route}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
    })

    if (!response.ok) throw fail('Could not download the file.')

    return Buffer.from(await response.arrayBuffer())
  },
}

export type EntrySummary = {
  id: string
  revision: number
  updatedAt: string
  deviceIds: string[]
  /** A device that held its key left the vault: it waits to be sealed again (rotateLeft). */
  rekey: boolean
  /** Null when this device cannot open it: not shared with it, or from a newer client. */
  shown: { type: EntryType; title: string } | null
}

export class InvalidEntry extends Error {
  readonly errors: EntryError[]

  constructor(errors: EntryError[]) {
    super('This entry is not valid.')
    this.errors = errors
  }
}

const base = '/mexerica-vault'
/** A title is at most 80 code points, 320 UTF-8 bytes; JSON escapes may double a few. */
const SUMMARY_BYTES = 1024

function summaryOf(raw: Buffer): EntrySummary['shown'] {
  const parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>

  return parsed.v === ENTRY_VERSION &&
    (ENTRY_TYPES as readonly unknown[]).includes(parsed.type) &&
    typeof parsed.title === 'string'
    ? { type: parsed.type as EntryType, title: parsed.title }
    : null
}

export function createEntryClient(deps: Partial<EntryDeps> = {}) {
  const d = { ...liveDeps, ...deps }

  const keyFor = async (found: Listed, bound: Bound) => {
    const mine = await d.mine()
    const wrapped = found.keys.find((key) => key.deviceId === mine.deviceId)

    if (!wrapped) return null

    return unwrapEntryKey(wrapped.wrapped, bound, mine.privateKey)
  }

  const capabilities = async () =>
    (
      await d
        .call<{ vaultEntries?: { version?: number; documents?: boolean } }>(
          'GET',
          `${base}/capabilities`,
        )
        .catch(() => null)
    )?.vaultEntries

  const client = {
    /** Whether this server keeps typed entries; an old one answers 404 or nothing. */
    async available(): Promise<boolean> {
      return (await capabilities())?.version === ENTRY_VERSION
    },

    /** Whether this server keeps document files: only with durable storage of the Vault's own. */
    async documents(): Promise<boolean> {
      const found = await capabilities()

      return found?.version === ENTRY_VERSION && found.documents === true
    },

    /** As `account` when given: the whole list then belongs to that one sign-in or fails. */
    async list(account?: SignedIn): Promise<EntrySummary[]> {
      const userId = account ? account.userId : await d.userId()

      if (!userId) throw fail('Sign in again to use the vault.')
      const { entries } = await d.call<{ entries: Listed[] }>(
        'GET',
        `${base}/entries`,
        undefined,
        account && { account },
      )

      return Promise.all(
        entries.map(async (found) => {
          const bound = { userId, id: found.id }
          const shown = await keyFor(found, bound)
            .then((key) =>
              key
                ? summaryOf(openPart(key, 'summary', bound, found.revision, found.summary))
                : null,
            )
            .catch(() => null)

          return {
            id: found.id,
            revision: found.revision,
            updatedAt: found.updatedAt,
            deviceIds: found.keys.map((key) => key.deviceId),
            rekey: found.rekey === true,
            shown,
          }
        }),
      )
    },

    async read(asked: string): Promise<{ entry: Entry; revision: number; deviceIds: string[] }> {
      const id = asked.toLowerCase()
      const userId = await d.userId()
      const { entry: found } = await d.call<{ entry: Stored }>(
        'GET',
        `${base}/entries/${encodeURIComponent(id)}`,
      )

      // The id asked for, never the one the server answers with: a server handing back entry B
      // for A is refused here, and B's blobs would not open under A's id anyway.
      if (found.id !== id) throw fail('The server answered with another entry.')
      const bound = { userId, id }
      const key = await keyFor(found, bound)

      if (!key) throw fail('This entry is not shared with this device.')
      const opened = checkEntry(
        JSON.parse(openPart(key, 'body', bound, found.revision, found.body).toString('utf8')),
        d.today(),
      )

      if (!opened.ok) throw fail('This entry was saved by a newer app. Update Mexerica to open it.')

      return {
        entry: opened.entry,
        revision: found.revision,
        deviceIds: found.keys.map((k) => k.deviceId),
      }
    },

    /**
     * Saves an entry under a new key, for this device and the enrolled `deviceIds`. `id` and
     * `revision` are the ones read; none for a new entry. Returns the saved id and revision.
     */
    async save(
      input: unknown,
      at: { id?: string; revision?: number; deviceIds?: string[] } = {},
      ready?: Ready,
    ): Promise<{ id: string; revision: number }> {
      const checked = checkEntry(input, d.today())

      if (!checked.ok) throw new InvalidEntry(checked.errors)
      const [userId, mine, known] = await Promise.all([d.userId(), d.mine(), d.devices()])
      const id = (at.id ?? d.newId()).toLowerCase()
      const revision = (at.revision ?? 0) + 1
      const bound = { userId, id }
      const key = newEntryKey()
      const wanted = new Set([mine.deviceId, ...(at.deviceIds ?? [])])
      const listed = known.filter((device) => device.state === 'enrolled' && wanted.has(device.id))
      const keys = (await d.confirmed(listed, mine, `entry:${id}`)).map((device) => ({
        deviceId: device.id,
        wrapped: wrapEntryKey(key, bound, Buffer.from(device.publicKey, 'base64')),
      }))
      const { entry } = checked
      // Padded with spaces to a fixed size, so it says nothing of the title's length.
      const json = Buffer.from(
        JSON.stringify({ v: ENTRY_VERSION, type: entry.type, title: entry.title }),
      )
      const summary = Buffer.concat([json, Buffer.alloc(SUMMARY_BYTES - json.length, ' ')])
      const account = await ready?.()
      const saved = await d.call<{ entry: Listed }>(
        'PUT',
        `${base}/entries/${encodeURIComponent(id)}`,
        {
          summary: sealPart(key, 'summary', bound, revision, summary),
          body: sealPart(key, 'body', bound, revision, Buffer.from(JSON.stringify(entry))),
          keys,
          revision: at.revision ?? null,
          files: entry.file ? [entry.file.object] : [],
        },
        { retry: false, account },
      )

      return { id: saved.entry.id, revision: saved.entry.revision }
    },

    async remove(id: string, revision: number): Promise<void> {
      await d.call(
        'DELETE',
        `${base}/entries/${encodeURIComponent(id.toLowerCase())}?revision=${String(revision)}`,
        undefined,
        { retry: false },
      )
    },

    /** Seals and uploads a document's file; the entry that names it is saved after. */
    async attach(name: string, bytes: Buffer) {
      return uploadFile(await d.userId(), name, bytes, (route, sealed) =>
        d.call('PUT', route, sealed, { retry: false }),
      )
    },

    /** The file of document `id`, opened, with the name it was saved under. */
    async fileOf(id: string) {
      const { entry } = await client.read(id)

      if (!entry.file) throw fail('This entry has no file.')

      return {
        name: withExtension(entry.file.name, entry.file.mime),
        bytes: await downloadFile(await d.userId(), entry.file, d.download),
      }
    },

    /**
     * Seals again, under a new key and for the same devices, every entry a departed device held
     * that this device opens; the server marks them when a device leaves the vault. An entry
     * another device rotated first is skipped. Returns how many this device sealed again.
     */
    async rotateLeft(): Promise<number> {
      let done = 0

      for (const listed of await client.list()) {
        if (!listed.rekey || !listed.shown) continue
        const { entry, revision, deviceIds } = await client.read(listed.id)
        const saved = await client
          .save(entry, { id: listed.id, revision, deviceIds })
          .catch(() => null)

        if (saved) done++
      }

      return done
    },
  }

  return client
}
