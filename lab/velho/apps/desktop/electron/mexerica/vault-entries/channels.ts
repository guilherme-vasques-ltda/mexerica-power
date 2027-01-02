// The IPC behind the typed Vault screens (MEP-561). A masked value leaves the main process only
// for the one field the person reveals; copying writes the clipboard here and clears it after a
// while, when it still holds that value. An edit that leaves a masked field blank keeps it.
// A login's one-time code is never a field here: it lives on this device only (vault-totp/).
// Showing or copying a value, and sharing an entry with more devices, ask the device first
// (MEP-1568); removing access, removing an entry and moving a legacy secret never do.
import { clipboard } from 'electron'

import { signedIn } from '../../account-request.ts'
import { getItem } from '../../vault/vault.ts'

import { InvalidEntry, createEntryClient } from './client.ts'
import { picked } from './file-channels.ts'
import { FIELDS } from './schema.ts'

import type { EntryForm, EntrySaved, EntryView } from '../../../src/mexerica/vault-entries/contract'
import type { SignedIn } from '../../account-request.ts'
import type { EntryConfirmKind } from '../vault-confirm-live.ts'
import type { Still } from '../vault-confirm.ts'
import type { Entry } from './schema.ts'

type Sender = { sender: { id: number } }

export const CLIPBOARD_CLEAR_MS = 30_000

type Clip = { readText: () => string | Promise<string>; writeText: (text: string) => void }
/** A login's one-time code on this device (MEP-804), kept apart from the entry. */
type LocalTotp = { remove: (id: string) => Promise<unknown>; reconcile: () => Promise<void> }
export type EntryChannelDeps = {
  client: ReturnType<typeof createEntryClient>
  clip: Clip
  legacy: (name: string) => Promise<string>
  later: (run: () => void, ms: number) => void
  totp: () => Promise<LocalTotp>
  /** Resolves when the person confirmed on this device, with `still` to call right before the
   *  value or access is handed over; rejects with the declined marker. `since`: the account read
   *  before the entry was, so a yes never covers what another account read. */
  confirm: (
    sender: number,
    kind: EntryConfirmKind,
    title: string,
    since?: SignedIn,
  ) => Promise<Still>
  account: () => Promise<SignedIn>
  /** This device's id in the vault: a new entry saved for it alone reaches no one new. */
  own: () => Promise<string | null>
}

const maskedIds = (entry: Entry) =>
  FIELDS[entry.type].filter((spec) => spec.visibility === 'masked').map((spec) => spec.id)

export function viewOf(id: string, read: { entry: Entry; revision: number; deviceIds: string[] }) {
  const { entry } = read
  const masked = new Set(maskedIds(entry))
  const view: EntryView = {
    id,
    revision: read.revision,
    deviceIds: read.deviceIds,
    type: entry.type,
    title: entry.title,
    shown: {},
    masked: [],
  }

  if (entry.alias !== undefined) view.alias = entry.alias
  if (entry.file)
    view.file = { name: entry.file.name, mime: entry.file.mime, size: entry.file.size }
  for (const [field, value] of Object.entries(entry.fields)) {
    if (value === undefined) continue
    if (masked.has(field)) view.masked.push(field)
    else view.shown[field] = value
  }

  return view
}

function maskedValue(entry: Entry, field: string): string {
  const value = maskedIds(entry).includes(field) ? entry.fields[field] : undefined

  if (value === undefined) throw new Error('This entry has no such field.')

  return value
}

/** The document's file: the one just picked, or on an edit left alone, the saved one. */
function fileFor(form: EntryForm, kept: Entry | null) {
  if (form.type !== 'document') return {}
  const file = form.file ? picked.take(form.file.token) : kept?.file

  return file ? { file } : {}
}

const saved = async (run: () => Promise<{ id: string; revision: number }>): Promise<EntrySaved> => {
  try {
    return { ok: true, ...(await run()) }
  } catch (error) {
    if (error instanceof InvalidEntry) return { ok: false, errors: error.errors }
    throw error
  }
}

export function vaultEntryChannels(deps: Partial<EntryChannelDeps> = {}) {
  const d: EntryChannelDeps = {
    client: createEntryClient(),
    clip: clipboard,
    legacy: getItem,
    later: (run, ms) => {
      setTimeout(run, ms).unref()
    },
    totp: async () => (await import('../vault-totp/live.ts')).totpStore,
    confirm: async (sender, kind, title, since) =>
      (await import('../vault-confirm-live.ts')).entryConfirm(sender, kind, title, since),
    account: signedIn,
    own: async () => (await (await import('../../vault/vault.ts')).loadDevice())?.deviceId ?? null,
    ...deps,
  }
  // Never fails the entry's own call: a code left behind is deleted on a later list.
  const withTotp = (run: (totp: LocalTotp) => Promise<unknown>) =>
    d
      .totp()
      .then(run)
      .catch(() => null)

  return {
    'vaultEntries:available': () => d.client.available(),
    'vaultEntries:documents': () => d.client.documents(),
    'vaultEntries:list': async () => {
      const listed = await d.client.list()

      // Online now: the codes of logins deleted on another device go too.
      void withTotp((totp) => totp.reconcile())

      return listed
    },
    'vaultEntries:open': async (_e: unknown, id: string) => viewOf(id, await d.client.read(id)),
    'vaultEntries:reveal': async (e: Sender, id: string, field: string) => {
      const since = await d.account()
      const { entry } = await d.client.read(id)
      const value = maskedValue(entry, field)

      const still = await d.confirm(e.sender.id, 'show', entry.title, since)

      await still()

      return value
    },
    'vaultEntries:copy': async (e: Sender, id: string, field: string) => {
      const since = await d.account()
      const { entry } = await d.client.read(id)
      const value = entry.fields[field]

      if (value === undefined) throw new Error('This entry has no such field.')
      const still = await d.confirm(e.sender.id, 'copy', entry.title, since)

      await still()
      d.clip.writeText(value)
      d.later(() => {
        void Promise.resolve(d.clip.readText()).then((now) => {
          if (now === value) d.clip.writeText('')
        })
      }, CLIPBOARD_CLEAR_MS)
    },
    'vaultEntries:save': (
      e: Sender,
      form: EntryForm,
      at: { id?: string; revision?: number; deviceIds?: string[] },
    ) =>
      saved(async () => {
        const read = at.id ? await d.client.read(at.id) : null
        const kept = read?.entry ?? null
        // A changed entry is refused by the server: only the devices that hold it now count.
        const reach = read ? read.deviceIds : [await d.own()]
        const still = at.deviceIds?.some((id) => !reach.includes(id))
          ? await d.confirm(e.sender.id, 'share', read?.entry.title ?? form.title)
          : null
        const fields: Record<string, string> = {}

        for (const [field, value] of Object.entries(form.fields)) {
          const old = kept?.type === form.type ? kept.fields[field] : undefined

          if (value !== null) fields[field] = value
          else if (old !== undefined && maskedIds(kept!).includes(field)) fields[field] = old
        }

        return d.client.save(
          {
            v: 2,
            type: form.type,
            title: form.title,
            ...(form.alias ? { alias: form.alias } : {}),
            fields,
            ...fileFor(form, kept),
          },
          at,
          still ?? undefined,
        )
      }),
    'vaultEntries:remove': async (_e: unknown, id: string, revision: number) => {
      await d.client.remove(id, revision)
      await withTotp((totp) => totp.remove(id.toLowerCase()))
    },
    'vaultEntries:fromLegacy': (_e: unknown, name: string, title: string) =>
      saved(async () =>
        d.client.save({ v: 2, type: 'api_key', title, fields: { key: await d.legacy(name) } }),
      ),
    'vaultEntries:rotate': () => d.client.rotateLeft(),
  }
}
