// The main process asks the device to confirm it is the person before a Vault value is shown or
// shared with more devices (MEP-1568). A refused or cancelled confirmation rejects with this
// marker, so the window shows nothing and does not treat it as an error.
export const VAULT_CONFIRM_DECLINED = 'mexerica-vault-confirm-declined'

export const isVaultConfirmDeclined = (err: unknown) =>
  String(err instanceof Error ? err.message : err).includes(VAULT_CONFIRM_DECLINED)
