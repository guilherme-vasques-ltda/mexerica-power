// Starting the Vault again (MEP-539) on the renderer side. The main process holds the challenge,
// the receipt and the new device's key: the window sees only which steps are left.
export type RestartMethod = 'password' | 'google' | 'apple' | 'oidc'
export type RestartStep = 'password' | 'social' | 'email_code' | 'mfa'

/** Where a confirmation stands: the steps left, none once the server issued its receipt. */
export type RestartProgress = { steps: RestartStep[]; done: boolean; browser?: boolean }
export type RestartAnswers = { password?: string; mfaCode?: string; emailCode?: string }
export type RestartDone = { generation: number; sessionsEnded: number }
/** What the server says of the last restart; `retiredHere` when this sign-in's device was retired. */
export type RestartNotice = { generation: number; restartedAt: string | null; retiredHere: boolean }

/** The restart part of window.api (electron/mexerica/vault-restart.ts). */
export type VaultRestartWindowApi = {
  /** Whether this server offers the restart: absent, the app offers nothing. */
  vaultRestartAvailable(): Promise<boolean>
  vaultRestartNotice(): Promise<RestartNotice | null>
  /** Starts confirming who the person is; a social method opens the system browser. */
  vaultRestartStart(method: RestartMethod): Promise<RestartProgress>
  vaultRestartAnswer(answers: RestartAnswers): Promise<RestartProgress>
  vaultRestartEmailCode(): Promise<void>
  /** Starts the Vault again with a key made here, kept only once the server answered. */
  vaultRestartFinish(endOtherSessions: boolean): Promise<RestartDone>
  /** Finishes a restart whose answer was lost, when the server holds a device for the kept key. */
  vaultRestartRecover(): Promise<boolean>
  vaultRestartCancel(): Promise<void>
}
