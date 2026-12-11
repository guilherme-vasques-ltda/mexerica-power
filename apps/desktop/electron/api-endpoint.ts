// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The backend this app talks to: a launch-time MEXERICA_API_URL (the legacy
// NUPHOS_API_URL/ATLAS_API_URL still accepted, e.g. from `bun run dev`), else
// the endpoint saved on the sign-in screen, else the Mexerica cloud. It is
// part of the account context (auth-session.ts), so a request's backend and
// token are always read together, and is mirrored in process.env (under the
// legacy name the spawned helpers read) so they inherit it.

import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { normalizedApi } from './auth/accounts.ts'
import { authSession } from './auth-session.ts'
import { checkedConfigPath, SAVED_API_PATH } from './cli-config-path.ts'

export const DEFAULT_API_URL = 'https://api.mexerica.app'

// What this process was launched with; resetting the switch returns here, so a
// `bun run dev` build never falls through to Nuphos Cloud.
const LAUNCH_API_URL =
  process.env.MEXERICA_API_URL || process.env.NUPHOS_API_URL || process.env.ATLAS_API_URL || ''

if (!process.env.MEXERICA_API_URL && !process.env.NUPHOS_API_URL && !process.env.ATLAS_API_URL) {
  const file = checkedConfigPath(SAVED_API_PATH)

  try {
    const saved = fs.readFileSync(file, 'utf8').trim()

    if (saved) process.env.NUPHOS_API_URL = saved
  } catch {
    // No saved endpoint: use the default.
  }
}

function fromEnv(): string {
  return (
    process.env.MEXERICA_API_URL ||
    process.env.NUPHOS_API_URL ||
    process.env.ATLAS_API_URL ||
    DEFAULT_API_URL
  )
}

authSession.start(fromEnv())

export function apiUrl(): string {
  return authSession.context().api
}

export function isApprovedBoxOrigin(api: string): boolean {
  return URL.canParse(api) && new URL(api).origin === DEFAULT_API_URL
}

/** Whether the backend is Nuphos Cloud rather than a self-hosted one. */
export function isNuphosCloud(): boolean {
  return new URL(apiUrl()).hostname.replace(/\.$/u, '') === new URL(DEFAULT_API_URL).hostname
}

/** A dev window may use Cloud, but must not advertise this computer there. */
export function deviceRegistrationAllowed(dev: boolean): boolean {
  return !dev || !isNuphosCloud()
}

/**
 * Saves the endpoint (`null` restores the launch-time one, else Nuphos Cloud)
 * and returns the new one. A different backend ends the session in memory.
 */
export function setApiUrl(raw: string | null): string {
  saveEndpoint(raw)
  authSession.moveTo(fromEnv())

  return apiUrl()
}

/** Saves `api` as the backend for the next launch and for the CLI; throws if it cannot. */
export function saveBackend(api: string): void {
  saveEndpoint(api)
}

/**
 * Signs in, in memory, as an account on the backend that issued its token, in
 * one step: nothing sees the token paired with another backend.
 */
export function useAccount(api: string, token: string | null, userId: string | null): void {
  const same = normalizedApi(api) === normalizedApi(apiUrl())

  authSession.use(same ? apiUrl() : normalizedApi(api), token, userId)
}

/** Writes the endpoint for the next launch and the CLI, and for helpers this process spawns. */
function saveEndpoint(raw: string | null): void {
  checkedConfigPath(SAVED_API_PATH)
  const dir = checkedConfigPath(path.dirname(SAVED_API_PATH))
  const file = path.join(dir, path.basename(SAVED_API_PATH))

  delete process.env.ATLAS_API_URL
  if (raw === null) {
    fs.rmSync(file, { force: true })
    if (LAUNCH_API_URL) process.env.NUPHOS_API_URL = LAUNCH_API_URL
    else delete process.env.NUPHOS_API_URL
  } else {
    const url = new URL(raw.trim())

    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Not an http(s) URL')
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temporary = `${file}.${randomUUID()}.tmp`

    try {
      fs.writeFileSync(temporary, `${url.origin}\n`, { mode: 0o600 })
      fs.renameSync(temporary, file)
    } finally {
      fs.rmSync(temporary, { force: true })
    }
    process.env.NUPHOS_API_URL = url.origin
  }
}
