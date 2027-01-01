// What this build keeps off until this product has what each one needs. The
// main process refuses them on its own (electron/mexerica/join-token.ts,
// electron/auth/passkey.ts and electron/main/mexerica/antigravity-google-cloud.ts),
// so none depends on what a window shows.

/**
 * Adding your own computer, by SSH or with the one-time command. Both run the
 * signed installer this product publishes, at the address the server names; a
 * server that names none gets no install command (JoinDialog).
 */
export const ADD_COMPUTER_ENABLED = true as boolean

export const ADD_COMPUTER_UNAVAILABLE = 'Adding your own computer is not available yet.'

/**
 * Passkeys in the desktop app: signing in, confirming it is you, and adding
 * one. The ceremony runs on a web page of this product in the system browser
 * (web.mexerica.app/passkey), where the passkeys belong.
 */
export const PASSKEYS_ENABLED = true as boolean

/**
 * Antigravity on a Google Cloud project (the upstream option in a custom provider). It runs on
 * this computer's gcloud sign-in and is kept hidden until it is reviewed for this product.
 */
export const ANTIGRAVITY_GOOGLE_CLOUD_ENABLED = false as boolean

export const ANTIGRAVITY_GOOGLE_CLOUD_UNAVAILABLE =
  'Antigravity on Google Cloud is not available in this app yet.'

/**
 * Files an agent attaches to its question (MEP-481). The server keeps them off
 * (MEXERICA_DECISION_FILES) and refuses them in the tool, so the transcript card,
 * which reads the call as the agent made it, does not draw them either.
 */
declare const __E2E_DECISION_FILES__: boolean
export const DECISION_FILES_ENABLED =
  typeof __E2E_DECISION_FILES__ !== 'undefined' && __E2E_DECISION_FILES__

export const MEXERICA_ENGINE_ENABLED = true as boolean
export const MEXERICA_ENGINE_VPS_ENABLED = false as boolean

// The Motion catalog entry and its in-chat studio ship together on Desktop.
export const MEXERICA_MOTION_ENABLED = true as boolean

export const MEXERICA_FISCAL_BR_ENABLED = true as boolean

export const MEXERICA_GAMES_ENABLED = true as boolean

export const CONTABILIDADE_BRASIL_ENABLED = true as boolean

// Catalog and ZIP downloads only. Installation never enables a schedule.
export const EVERYDAY_AGENTS_ENABLED = true as boolean
