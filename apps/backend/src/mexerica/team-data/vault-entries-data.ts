// What typed Vault entries keep, for the registry (MEP-561): the person's own, sealed on their
// devices, gone with the account as the legacy items are.
import { eraseVaultFiles, sweepPendingFiles } from '../vault-entries/files'
import { eraseVaultProofs } from '../vault-approval/approval'
import { eraseVaultEntries } from '../vault-entries/store'

import type { TeamDataEntry } from './registry'

export const VAULT_ENTRIES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_vault_entries',
    holds:
      "A person's typed Vault entries: an opaque id, a revision, sealed summary and body, and the entry key wrapped for their devices; never a type, title or field",
    exported: false,
    why: 'A personal vault is not team data, and only the person’s devices can open it',
    eraseAccount: eraseVaultEntries,
  },
  {
    collection: 'mexerica_vault_files',
    holds:
      "The files a person's typed Vault documents hold, sealed on their devices under keys only the entry body names; the server sees an opaque id, a size and which entry lists it",
    exported: false,
    why: 'A personal vault is not team data, and only the person’s devices can open it',
    eraseAccount: eraseVaultFiles,
    sweep: () => sweepPendingFiles(),
  },
  {
    collection: 'mexerica_vault_proofs',
    holds:
      'Open challenges that tie a sign-in session to a Vault device holding its key: ids, a hash of the expected answer and an expiry; never a key',
    exported: false,
    why: 'Short-lived sign-in checks, not team data',
    eraseAccount: eraseVaultProofs,
    expiresWithin: '5 minutes',
  },
]
