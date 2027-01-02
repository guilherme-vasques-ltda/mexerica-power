// Typed Vault entries (MEP-561) on the renderer side. The main process holds the device key and
// every entry key; the renderer sees an entry's title, type, alias and the fields shown to a Bot
// (site, login, username). A masked field (a password, a key, personal data) reaches the window
// only when the person reveals that one field, and copying one happens in the main process.
export type EntryType = 'site' | 'api_key' | 'login' | 'document' | 'identity' | 'note'

export type EntrySummary = {
  id: string
  revision: number
  updatedAt: string
  deviceIds: string[]
  rekey: boolean
  /** Null when this device cannot open it: not shared with it, or saved by a newer app. */
  shown: { type: EntryType; title: string } | null
}

/** An opened entry as the window sees it: masked fields by name only. */
export type EntryView = {
  id: string
  revision: number
  deviceIds: string[]
  type: EntryType
  title: string
  alias?: string
  /** The fields a Bot may see, with their values. */
  shown: Partial<Record<string, string>>
  /** The masked fields this entry holds, without their values. */
  masked: string[]
  /** A document's file, by name only: its bytes and key stay in the main process. */
  file?: { name: string; mime: string; size: number }
}

/** What the form sends. A masked field left `null` on an edit keeps its saved value. */
export type EntryForm = {
  type: EntryType
  title: string
  alias?: string
  fields: Record<string, string | null>
  /** A document's file: a token from vaultEntryPickFile, or null on an edit to keep the saved one. */
  file?: { token: string } | null
}

export type EntryError = { field: string; code: string }
export type EntrySaved =
  { ok: true; id: string; revision: number } | { ok: false; errors: EntryError[] }

/**
 * A login's one-time code on this computer (MEP-804), as the window sees it: its state and the
 * sites it may be entered on. The setup link, the key and a code never reach the window.
 */
export type TotpView =
  | { state: 'unavailable' }
  | { state: 'absent' }
  | { state: 'needs_confirmation'; origins: string[] }
  | { state: 'configured'; origins: string[]; revision: number }
export type TotpAnswer = { ok: true } | { ok: false; code: string }

/** The typed-entry part of window.api (electron/mexerica/vault-entries/preload.ts). */
export type VaultEntriesWindowApi = {
  vaultEntriesAvailable(): Promise<boolean>
  /** Whether this server keeps document files (durable storage of the Vault's own). */
  vaultEntriesDocuments(): Promise<boolean>
  vaultEntriesList(): Promise<EntrySummary[]>
  vaultEntryOpen(id: string): Promise<EntryView>
  vaultEntryReveal(id: string, field: string): Promise<string>
  vaultEntryCopy(id: string, field: string): Promise<void>
  vaultEntrySave(
    form: EntryForm,
    at: { id?: string; revision?: number; deviceIds?: string[] },
  ): Promise<EntrySaved>
  vaultEntryRemove(id: string, revision: number): Promise<void>
  vaultEntryFromLegacy(name: string, title: string): Promise<EntrySaved>
  vaultEntriesRotate(): Promise<number>
  vaultEntryPickFile(): Promise<PickedFile | { refused: 'too_large' | 'unsupported' } | null>
  vaultEntrySaveFileCopy(id: string): Promise<boolean>
  vaultTotpState(id: string): Promise<TotpView>
  /** Opens the setup window for this login at the revision shown; resolves when it closes. */
  vaultTotpSetup(id: string, revision: number): Promise<TotpAnswer>
  vaultTotpConfirm(id: string, revision: number): Promise<TotpAnswer>
  vaultTotpRemove(id: string): Promise<TotpAnswer>
}

/** A file chosen for a document, sealed and uploaded already; the token names it to the save. */
export type PickedFile = { token: string; name: string; mime: string; size: number }
