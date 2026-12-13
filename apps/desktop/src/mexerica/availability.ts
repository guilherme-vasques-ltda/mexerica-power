// What this build keeps off until this product has what each one needs. The
// main process refuses both on its own (electron/atlas/boxes.ts and
// electron/auth/passkey.ts), so neither depends on what a window shows.

/**
 * Adding your own computer, by SSH or with the one-time command. Both run an
 * installer on that computer and hand it the pairing credential, so they wait
 * for an installer this product publishes.
 */
export const ADD_COMPUTER_ENABLED = false as boolean

export const ADD_COMPUTER_UNAVAILABLE = 'Adding your own computer is not available yet.'

/**
 * Passkeys in the desktop app: signing in, confirming it is you, and adding
 * one. The ceremony runs on a web page in the system browser, so it waits for
 * a page and a domain of this product.
 */
export const PASSKEYS_ENABLED = false as boolean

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
