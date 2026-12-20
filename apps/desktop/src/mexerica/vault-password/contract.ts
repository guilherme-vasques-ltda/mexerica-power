// The Vault password (MEP-1017) on the window side. The main process holds the Vault key, the
// seal and the device key: the window sees only whether a password is set and opened here.
export type VaultPasswordKind = 'password' | 'generated'

export type VaultPasswordStatus = {
  /** Whether this server offers the Vault password; absent, the app offers approval only. */
  available: boolean
  set: boolean
  kind?: VaultPasswordKind
  /** Whether this computer holds the Vault key the password opens. */
  unlockedHere: boolean
}

/** The Vault password part of window.api (electron/mexerica/vault-password). */
export type VaultPasswordWindowApi = {
  vaultPasswordStatus(): Promise<VaultPasswordStatus>
  /** A strong key made here for the person to keep, in groups of four. */
  vaultPasswordNewKey(): Promise<string>
  /** Creates the password, or changes it; `fresh` also makes a new Vault key. */
  vaultPasswordCreate(kind: VaultPasswordKind, secret: string, fresh?: boolean): Promise<void>
  /** Types the password here: joins the Vault, or trusts its key from now on. */
  vaultPasswordUnlock(secret: string): Promise<void>
  vaultPasswordSync(): Promise<void>
}
