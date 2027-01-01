// Vault values opened on this computer: the files they go to, kept briefly, and the prints
// that let local_exec and the agents' acp-shim mask them (runtime/image/mexerica/vault-mask.mjs).
import { mkdtempSync, realpathSync, rmSync, utimesSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { rememberVaultValue, vaultMasker } from '../../../runtime/image/mexerica/vault-mask.mjs'

import { runtimeOverridePath } from './cli-host-paths.ts'

/** How long an opened value's file stays unless the server asks for more, or takes it back. */
export const VAULT_FILE_TTL_MS = 10 * 60_000

/** What every directory of opened values starts with; the process that made it comes next. */
export const VAULT_DIR_PREFIX = 'mexerica-vault-'

let dir: string | null = null

/** This process's own directory (0700) for opened values and their prints, gone on exit. */
export function vaultTempDir(): string {
  if (!dir) {
    const made = mkdtempSync(path.join(os.tmpdir(), `${VAULT_DIR_PREFIX}${String(process.pid)}-`))

    process.once('exit', () => rmSync(made, { recursive: true, force: true }))
    dir = made
  }

  return dir
}

/** Where the prints are, for the agents' shims (MEXERICA_VAULT_MASKS). */
export const vaultMasksFile = () => path.join(vaultTempDir(), 'masks.json')

/**
 * What runtime-guard.sh needs to run an agent's shell output through the mask filter: this
 * app as Node, and the filter in the bundle beside the guard. Nothing without the app's path.
 */
export function vaultFilterEnv(launch: { nodeExecPath?: string; bundle: { root: string } }): {
  MEXERICA_VAULT_NODE?: string
  MEXERICA_VAULT_FILTER?: string
} {
  if (!launch.nodeExecPath) return {}

  return {
    MEXERICA_VAULT_NODE: launch.nodeExecPath,
    MEXERICA_VAULT_FILTER: runtimeOverridePath(
      launch.bundle.root,
      'mexerica/vault-mask-filter.mjs',
    ),
  }
}

/** Each opened value's file, or its opening's folder, and when it goes by the clock. */
const kept = new Map<string, { until: number; timer: NodeJS.Timeout }>()

const RETRY_MS = 5_000

function goIn(entry: string, ms: number): NodeJS.Timeout {
  return setTimeout(() => {
    try {
      removeVaultEntry(entry)
    } catch {
      // Still held by whoever reads it (Windows): its time is over, so it is tried until it goes.
      kept.set(entry, { until: 0, timer: goIn(entry, RETRY_MS) })
    }
  }, ms).unref()
}

/** Counts `entry`'s time again from now. Its own date says so too, to another process. */
export function keepVaultEntry(entry: string): void {
  clearTimeout(kept.get(entry)?.timer)
  const now = Date.now()

  utimesSync(entry, now / 1000, now / 1000)
  kept.set(entry, { until: now + VAULT_FILE_TTL_MS, timer: goIn(entry, VAULT_FILE_TTL_MS) })
}

/** Throws while it cannot be removed. The value stays masked: its prints are not in it. */
export function removeVaultEntry(entry: string): void {
  rmSync(entry, { recursive: true, force: true })
  clearTimeout(kept.get(entry)?.timer)
  kept.delete(entry)
}

export const vaultEntryKept = (entry: string) => (kept.get(entry)?.until ?? 0) > Date.now()

/** Timers stand still while a computer sleeps, so what is over by the clock goes here. */
export function dropExpiredVaultFiles(): void {
  for (const [entry, { until }] of kept)
    try {
      if (until <= Date.now()) removeVaultEntry(entry)
    } catch {
      // Its own timer tries again.
    }
}

/**
 * Remembers `name`'s prints for masking and removes its file once it has had time to be read,
 * counted again from each opening.
 */
export function openedVaultValue(file: string, name: string, value: string): void {
  rememberVaultValue(vaultMasksFile(), name, value)
  keepVaultEntry(file)
}

/** Whether `file` (an existing path, links resolved) is anywhere among the opened values. */
export function isOpenedVaultFile(file: string): boolean {
  if (!dir) return false

  return realpathSync(file).startsWith(realpathSync(dir) + path.sep)
}

let masker: ReturnType<typeof vaultMasker> | null = null

/** `text` with every value opened on this computer swapped for [vault:NAME]. */
export function maskVaultValues(text: string): string {
  masker ??= vaultMasker(vaultMasksFile())

  return masker.text(text)
}
