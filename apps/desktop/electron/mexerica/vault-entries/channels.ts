// The IPC behind the typed Vault screens (MEP-561). A masked value leaves the main process only
// for the one field the person reveals; copying writes the clipboard here and clears it after a
// while, when it still holds that value. An edit that leaves a masked field blank keeps it.
import { clipboard } from 'electron'

import { getItem } from '../../vault/vault.ts'

import { InvalidEntry, createEntryClient } from './client.ts'
import { picked } from './file-channels.ts'
import { FIELDS } from './schema.ts'

import type { Entry } from './schema.ts'
import type { EntryForm, EntrySaved, EntryView } from '../../../src/mexerica/vault-entries/contract'

export const CLIPBOARD_CLEAR_MS = 30_000

type Clip = { readText: () => string | Promise<string>; writeText: (text: string) => void }
export type EntryChannelDeps = {
  client: ReturnType<typeof createEntryClient>
  clip: Clip
  legacy: (name: string) => Promise<string>
  later: (run: () => void, ms: number) => void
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
    ...deps,
  }

  return {
    'vaultEntries:available': () => d.client.available(),
    'vaultEntries:documents': () => d.client.documents(),
    'vaultEntries:list': () => d.client.list(),
    'vaultEntries:open': async (_e: unknown, id: string) => viewOf(id, await d.client.read(id)),
    'vaultEntries:reveal': async (_e: unknown, id: string, field: string) =>
      maskedValue((await d.client.read(id)).entry, field),
    'vaultEntries:copy': async (_e: unknown, id: string, field: string) => {
      const { entry } = await d.client.read(id)
      const value = entry.fields[field]

      if (value === undefined) throw new Error('This entry has no such field.')

      d.clip.writeText(value)
      d.later(() => {
        void Promise.resolve(d.clip.readText()).then((now) => {
          if (now === value) d.clip.writeText('')
        })
      }, CLIPBOARD_CLEAR_MS)
    },
    'vaultEntries:save': (
      _e: unknown,
      form: EntryForm,
      at: { id?: string; revision?: number; deviceIds?: string[] },
    ) =>
      saved(async () => {
        const kept = at.id ? (await d.client.read(at.id)).entry : null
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
        )
      }),
    'vaultEntries:remove': (_e: unknown, id: string, revision: number) =>
      d.client.remove(id, revision),
    'vaultEntries:fromLegacy': (_e: unknown, name: string, title: string) =>
      saved(async () =>
        d.client.save({ v: 2, type: 'api_key', title, fields: { key: await d.legacy(name) } }),
      ),
    'vaultEntries:rotate': () => d.client.rotateLeft(),
  }
}
