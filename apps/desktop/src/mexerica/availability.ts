// What this build keeps off until this product has what each one needs. The
// main process refuses them on its own (electron/atlas/boxes.ts,
// electron/auth/passkey.ts and electron/main/mexerica/antigravity-google-cloud.ts),
// so none depends on what a window shows.

/**
 * Adding your own computer, by SSH or with the one-time command. Both run an
 * installer on that computer and hand it the pairing credential, so they wait
 * for an installer this product publishes.
 */
export const ADD_COMPUTER_ENABLED = false as boolean

export const ADD_COMPUTER_UNAVAILABLE = 'Adding your own computer is not available yet.'

/**
 * Passkeys in the desktop app: signing in, confirming it is you, and adding
 * one. The ceremony runs on a web page of this product in the system browser
 * (web.mexerica.app/passkey), where the passkeys belong.
 */
export const PASSKEYS_ENABLED = true as boolean

export const PASSKEYS_UNAVAILABLE = 'Passkeys are not available in this app yet.'

/**
 * Public Bots: teammates finding a Bot and adding it to their chats. The server keeps them off
 * (apps/backend/src/mexerica/public-bots.ts), so the app offers no switch for them either.
 */
export const PUBLIC_BOTS_ENABLED = false as boolean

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
export const DECISION_FILES_ENABLED = false as boolean

export const MEXERICA_ENGINE_ENABLED = true as boolean
export const MEXERICA_ENGINE_VPS_ENABLED = false as boolean

/**
 * Keeps the files of each round a Bot runs on this computer, to undo it (MEP-1305). Off until
 * the card and the undo exist, so no copy is kept that the person cannot see or erase.
 */
export const TURN_UNDO_ENABLED = false as boolean
