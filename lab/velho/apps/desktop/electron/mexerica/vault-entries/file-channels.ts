// The IPC for a typed Vault document's file (MEP-561). Picking one opens the system dialog here,
// checks, seals and uploads the file, and hands the window a token; saving a copy asks first.
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { app, dialog } from 'electron'

import { signedIn } from '../../account-request.ts'
import { requireMainProcessConsent } from '../../consent.ts'
import { t } from '../../main/i18n.ts'

import { createEntryClient } from './client.ts'
import { FileRefused } from './files.ts'

import type { PickedFile } from '../../../src/mexerica/vault-entries/contract'
import type { SignedIn } from '../../account-request.ts'
import type { EntryConfirmKind } from '../vault-confirm-live.ts'
import type { Still } from '../vault-confirm.ts'
import type { FileRef } from './file.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

export const PICKED_TTL_MS = 60 * 60_000

/** Files picked and not yet saved into an entry, by token; a token unused for an hour is gone. */
export const picked = (() => {
  const refs = new Map<string, { ref: FileRef; at: number }>()

  return {
    add(ref: FileRef, now = Date.now()) {
      for (const [token, held] of refs) if (now - held.at > PICKED_TTL_MS) refs.delete(token)
      const token = randomUUID()

      refs.set(token, { ref, at: now })

      return token
    },
    take(token: string, now = Date.now()): FileRef | undefined {
      const held = refs.get(token)

      refs.delete(token)

      return held && now - held.at <= PICKED_TTL_MS ? held.ref : undefined
    },
  }
})()

export type FileChannelDeps = {
  client: ReturnType<typeof createEntryClient>
  /** The path the person chose to open, or null. */
  choose: () => Promise<string | null>
  /** Whether the person agrees to save a readable copy, and where; null when not. */
  saveTo: (name: string, sender: WebContents) => Promise<string | null>
  read: (path: string) => Promise<Buffer>
  write: (path: string, bytes: Buffer) => Promise<void>
  /** Resolves when the person confirmed on this device; rejects with the declined marker.
   *  `since`: the account read before the entry was. */
  confirm: (
    sender: number,
    kind: EntryConfirmKind,
    title: string,
    since?: SignedIn,
  ) => Promise<Still>
  account: () => Promise<SignedIn>
}

// Under the e2e harness the system dialogs are skipped, as channels-file-transfer.ts does: the
// file to pick and the folder a copy lands in come from its environment.
// Never in a packaged app.
const e2e = (name: string) => (app.isPackaged ? undefined : process.env[name])
const E2E_PICK = e2e('NUPHOS_E2E_VAULT_FILE')
const E2E_SAVE_DIR = e2e('NUPHOS_E2E_SAVE_DIR')

const liveDeps = (): FileChannelDeps => ({
  client: createEntryClient(),
  choose: async () => {
    if (E2E_PICK) return E2E_PICK
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'PDF, JPEG, PNG', extensions: ['pdf', 'jpg', 'jpeg', 'png'] }],
    })

    return result.canceled ? null : (result.filePaths[0] ?? null)
  },
  saveTo: async (name, sender) => {
    if (E2E_SAVE_DIR) {
      await mkdir(E2E_SAVE_DIR, { recursive: true })

      return join(E2E_SAVE_DIR, name)
    }
    const agreed = await requireMainProcessConsent(sender, {
      title: t('Save a copy'),
      message: t('Save a readable copy of this file?'),
      detail: t('The copy is not encrypted: anyone who can open its folder can read it.'),
      confirmLabel: t('Save a copy'),
    })

    if (!agreed) return null
    const result = await dialog.showSaveDialog({ defaultPath: name })

    return result.canceled ? null : (result.filePath ?? null)
  },
  read: (path) => readFile(path),
  confirm: async (sender, kind, title, since) =>
    (await import('../vault-confirm-live.ts')).entryConfirm(sender, kind, title, since),
  account: signedIn,
  write: async (path, bytes) => {
    await writeFile(path, bytes, { mode: 0o600 })
    // A file written over keeps its old mode: this one is readable by its owner alone.
    await chmod(path, 0o600)
  },
})

export function vaultFileChannels(deps: Partial<FileChannelDeps> = {}) {
  const d = { ...liveDeps(), ...deps }

  return {
    'vaultEntries:pickFile': async (): Promise<
      PickedFile | { refused: 'too_large' | 'unsupported' } | null
    > => {
      const path = await d.choose()

      if (!path) return null
      try {
        const ref = await d.client.attach(basename(path), await d.read(path))

        return { token: picked.add(ref), name: ref.name, mime: ref.mime, size: ref.size }
      } catch (error) {
        if (error instanceof FileRefused) return { refused: error.code }
        throw error
      }
    },
    'vaultEntries:saveFileCopy': async (e: IpcMainInvokeEvent, id: string): Promise<boolean> => {
      const since = await d.account()
      const { entry } = await d.client.read(id)
      const still = await d.confirm(e.sender.id, 'copy', entry.title, since)
      const { name, bytes } = await d.client.fileOf(id)
      const path = await d.saveTo(name, e.sender)

      if (!path) return false
      await still()
      await d.write(path, bytes)

      return true
    },
  }
}
