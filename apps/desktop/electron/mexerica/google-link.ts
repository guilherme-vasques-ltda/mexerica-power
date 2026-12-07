import crypto from 'node:crypto'
import { createServer } from 'node:http'

import { shell } from 'electron'

import { apiUrl } from '../api-endpoint.ts'
import { call } from '../atlas/client'
import { buildAtlasError } from '../atlas/error.ts'
import { LOGIN_TIMEOUT_MS, listenOnLoopback, onCallback } from '../auth/callback-server.ts'
import { errorPage, SUCCESS_HTML } from '../auth/pages.ts'
import { registerNativeSession } from '../auth/plan.ts'

import type { GoogleLinkStatus } from '../../src/mexerica/google-link'

/**
 * Connecting Google to the signed-in account (Settings → Account → Google). The server ties the
 * request to this session; the browser only proves the Google account, and the account is
 * changed by the last call, made here with the session and the verifier that never left this app.
 */
export const googleLinkStatus = () => call<GoogleLinkStatus>('GET', '/auth/social/google/link')

export const disconnectGoogle = () =>
  call<GoogleLinkStatus>('DELETE', '/auth/social/google/link', undefined, { retry: false })

async function browserReturn(server: ReturnType<typeof createServer>, clientState: string) {
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(buildAtlasError('Connecting Google took too long', 'google_link_timeout')),
      LOGIN_TIMEOUT_MS,
    )

    onCallback(server, clientState, (hit) => {
      const failure = hit.params.get('error')
      const code = hit.params.get('code')

      clearTimeout(timer)
      if (failure || !code) {
        hit.respond(400, errorPage('Google was not connected. You can close this tab.'))
        reject(buildAtlasError('Google was not connected', failure ?? 'google_link_failed'))

        return
      }
      hit.respond(200, SUCCESS_HTML)
      resolve(code)
    })
  })
}

export async function connectGoogle(): Promise<void> {
  const server = createServer()
  const port = await listenOnLoopback(server)

  try {
    const clientState = crypto.randomBytes(16).toString('hex')
    const codeVerifier = crypto.randomBytes(48).toString('base64url')
    const handle = await registerNativeSession(apiUrl(), {
      redirectUri: `http://127.0.0.1:${String(port)}/callback`,
      codeChallenge: crypto.createHash('sha256').update(codeVerifier).digest('base64url'),
      clientState,
    })
    const { url } = await call<{ url: string }>(
      'POST',
      '/auth/social/google/link/start',
      { handle },
      { retry: false },
    )
    const returned = browserReturn(server, clientState)

    returned.catch(() => undefined)
    await shell.openExternal(url)
    const code = await returned

    await call(
      'POST',
      '/auth/social/google/link/complete',
      { handle, codeVerifier, code },
      { retry: false },
    )
  } finally {
    server.close()
  }
}
