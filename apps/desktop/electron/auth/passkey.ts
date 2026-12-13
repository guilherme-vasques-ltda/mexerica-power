// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

import { shell } from 'electron'

import { PASSKEYS_ENABLED } from '../../src/mexerica/availability.ts'
import { WEB_BASE_URL } from '../web-base-url.ts'

import { listenOnLoopback, LOGIN_TIMEOUT_MS, onCallback } from './callback-server.ts'
import { PASSKEY_DONE_HTML } from './pages.ts'
import {
  PASSKEY_ERROR,
  passkeyError,
  passkeyPageUrl,
  readPasskeyAnswer,
} from './passkey-ceremony.ts'

/**
 * Runs a passkey ceremony in the system browser. The passkeys belong to this
 * product's domain, which the app cannot claim as its relying party, so the
 * product's own /passkey page runs `navigator.credentials` with the backend's
 * options and sends the answer back to a loopback listener here. The answer is
 * only good for the challenge in `options`, on this app's own request to the
 * backend.
 */
export async function runPasskeyCeremony(
  mode: 'get' | 'create',
  options: unknown,
): Promise<unknown> {
  // Refused before any page is opened in the browser (mexerica/availability.ts).
  if (!PASSKEYS_ENABLED) throw passkeyError(PASSKEY_ERROR.unavailable)
  const server = createServer()
  const port = await listenOnLoopback(server)
  const state = randomBytes(16).toString('base64url')

  try {
    const answer = new Promise<unknown>((resolve, reject) => {
      onCallback(server, state, (hit) => {
        hit.respond(200, PASSKEY_DONE_HTML)
        try {
          resolve(readPasskeyAnswer(hit.params.get('credential')))
        } catch (err) {
          reject(err instanceof Error ? err : passkeyError(PASSKEY_ERROR.unreadable))
        }
      })
    })

    await shell.openExternal(passkeyPageUrl(WEB_BASE_URL, { mode, options, port, state }))

    return await Promise.race([
      answer,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(passkeyError(PASSKEY_ERROR.timeout)), LOGIN_TIMEOUT_MS).unref(),
      ),
    ])
  } finally {
    server.close()
  }
}
