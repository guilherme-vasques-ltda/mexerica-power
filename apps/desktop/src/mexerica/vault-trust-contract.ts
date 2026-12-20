/** The "Confirm this device" part of window.api (electron/mexerica/vault-trust-preload.ts). */
export type VaultTrustWindowApi = {
  /** This device and the ones whose code the person compared here: new keys go only to them. */
  vaultConfirmedDevices(): Promise<string[]>
  /** Trusts the device whose code the person compared; resolves with how many items it got. */
  vaultConfirmDevice(deviceId: string, fingerprint: string): Promise<number>
}

/** What removing a Vault device did (MEP-539); `sessionEnded` absent when the server does not say. */
export type VaultRemoval = { thisDevice: boolean; sessionEnded?: boolean }
