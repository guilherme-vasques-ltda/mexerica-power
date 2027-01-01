// What typed Vault entries keep, for the registry (MEP-561): the person's own, sealed on their
// devices, gone with the account as the legacy items are.
import { eraseVaultFiles, sweepPendingFiles } from '../vault-entries/files'
import { eraseVaultProofs } from '../vault-approval/proof'
import { eraseVaultEntries } from '../vault-entries/store'
import { VAULT_OPENINGS_COLLECTION, vaultOpenings } from '../vault-openings/store'
import { eraseVaultPasswords, eraseVaultRecoveryWraps } from '../vault-password/store'
import { eraseVaultRestarts } from '../vault-restart/restart'

import type { TeamDataEntry } from './registry'

export const VAULT_ENTRIES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: VAULT_OPENINGS_COLLECTION,
    holds:
      'The Vault items open on a computer while a turn runs (MEP-3002): ids of the conversation, turn, person, computer and item, and times; never a name, a value or a path. Each leaves once the computer says it is gone, or with its conversation',
    exported: false,
    why: 'It is about turns running now, on computers of this team',
    eraseTeam: (teamId) => vaultOpenings().deleteMany({ teamId }),
    eraseAccount: (userId) =>
      vaultOpenings().deleteMany({ $or: [{ userId }, { 'computer.userId': userId }] }),
  },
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
  {
    collection: 'mexerica_vault_restarts',
    holds:
      'Proofs of identity for starting the Vault again (hashes only, never a password, code or receipt) and a record of each restart: account, generation, new device. The Vault generations before a restart stay in the Vault collections under an owner key of their own, sealed and unread',
    exported: false,
    why: 'Sign-in checks and the Vault, which stays sealed on the person’s devices, are not team data',
    eraseAccount: eraseVaultRestarts,
  },
  {
    collection: 'mexerica_vault_passwords',
    holds:
      "The Vault password's seal (MEP-1017): the Vault key's private half sealed on the person's device under a key their password derives, the salt and settings to derive it, the key's public half and the devices it endorses; never the password or a key the server can use",
    exported: false,
    why: 'A personal vault is not team data, and only the person’s password opens it',
    eraseAccount: eraseVaultPasswords,
  },
  {
    collection: 'mexerica_vault_recovery_wraps',
    holds:
      "Item and entry keys wrapped on the person's devices for the Vault key, with the item name or entry id and revision they were read at",
    exported: false,
    why: 'A personal vault is not team data, and only the person’s devices can open it',
    eraseAccount: eraseVaultRecoveryWraps,
  },
]
