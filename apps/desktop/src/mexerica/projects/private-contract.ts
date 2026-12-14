// "Só eu" project notes (MEP-501) as main hands them to the renderer, already opened.
import type { NoteDraft, NoteKind } from './contract.ts'

/** Answered by main itself, which seals and opens them with the person's Vault key. */
export type PrivateOperation =
  | { kind: 'privateNotes'; projectId: string }
  | { kind: 'addPrivate'; projectId: string; note: NoteDraft }
  | { kind: 'editPrivate'; projectId: string; noteId: string; version: number; note: NoteDraft }
  | { kind: 'dropPrivate'; noteId: string }
  | { kind: 'privateDevices' }
  | { kind: 'trustPrivate'; deviceId: string; fingerprint: string }
  /** The person compared the notes key code with another of their devices. */
  | { kind: 'confirmPrivateKey'; code: string }
  /** A person who lost every device that read their notes: a new key, the old notes deleted. */
  | { kind: 'startPrivateOver' }

/** A "só eu" note opened on this device; `text` is null when no key here opens it. */
export type PrivateNote = {
  id: string
  kind: NoteKind
  text: string | null
  version: number
  updatedAt: string
}

/** Whether this device holds the person's notes key, and why not when it does not. */
export type PrivateKeyState =
  'ready' | 'none' | 'noDevice' | 'notShared' | 'changed' | 'unverified' | 'restarted'

export type PrivateNotes = {
  key: PrivateKeyState
  items: PrivateNote[]
  /** The server sent an older version of a note than this app already saw. */
  rolledBack: boolean
  /** The notes key code to compare between devices, when this device opens the keyring. */
  code?: string
}

/** One of the person's own devices that may read their private notes. */
export type PrivateDevice = {
  id: string
  name: string
  fingerprint: string
  thisDevice: boolean
  /** Holds the notes key now. */
  reads: boolean
}
