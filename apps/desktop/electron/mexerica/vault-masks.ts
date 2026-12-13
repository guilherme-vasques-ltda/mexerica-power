// Vault values opened on this computer: the files they go to, kept briefly, and the prints
// that let local_exec and the agents' acp-shim mask them (runtime/image/mexerica/vault-mask.mjs).
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { rememberVaultValue, vaultMasker } from '../../../runtime/image/mexerica/vault-mask.mjs'

/** How long an opened value's file stays, so a command can still read it. */
export const VAULT_FILE_TTL_MS = 10 * 60_000

let dir: string | null = null

/** This process's own directory (0700) for opened values and their prints, gone on exit. */
export function vaultTempDir(): string {
  if (!dir) {
    const made = mkdtempSync(path.join(os.tmpdir(), 'mexerica-vault-'))

    process.once('exit', () => rmSync(made, { recursive: true, force: true }))
    dir = made
  }

  return dir
}

/** Where the prints are, for the agents' shims (MEXERICA_VAULT_MASKS). */
export const vaultMasksFile = () => path.join(vaultTempDir(), 'masks.json')

const removals = new Map<string, NodeJS.Timeout>()

/**
 * Remembers `name`'s prints for masking and removes its file once it has had time to be read,
 * counted again from each opening.
 */
export function openedVaultValue(file: string, name: string, value: string): void {
  rememberVaultValue(vaultMasksFile(), name, value)
  clearTimeout(removals.get(file))
  const removal = setTimeout(() => {
    removals.delete(file)
    rmSync(file, { force: true })
  }, VAULT_FILE_TTL_MS)

  removal.unref()
  removals.set(file, removal)
}

/** Whether `file` (an existing path, links resolved) is one of the opened values' own files. */
export function isOpenedVaultFile(file: string): boolean {
  if (!dir) return false
  const own = realpathSync(dir)

  return path.dirname(realpathSync(file)) === own
}

let masker: ReturnType<typeof vaultMasker> | null = null

/** `text` with every value opened on this computer swapped for [vault:NAME]. */
export function maskVaultValues(text: string): string {
  masker ??= vaultMasker(vaultMasksFile())

  return masker.text(text)
}
