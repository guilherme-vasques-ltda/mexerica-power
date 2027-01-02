import crypto from 'node:crypto'
import { createServer } from 'node:http'

import { shell } from 'electron'

import { apiUrl } from '../api-endpoint.ts'
import { call } from '../atlas/client'
import { buildAtlasError } from '../atlas/error.ts'
import { LOGIN_TIMEOUT_MS, listenOnLoopback, onCallback } from '../auth/callback-server.ts'
import { errorPage, successHtml } from '../auth/pages.ts'
import { registerNativeSession, socialOptions } from '../auth/plan.ts'
import { t } from '../main/i18n.ts'

import type { AccountSocialLinks, GoogleLinkStatus } from '../../src/mexerica/google-link'

/**
 * Connecting Google to the signed-in account (Settings → Account → Google). The server ties the
 * request to this session; the browser only proves the Google account, and the account is
 * changed by the last call, made here with the session and the verifier that never left this app.
 */
export const googleLinkStatus = () => call<GoogleLinkStatus>('GET', '/auth/social/google/link')

export const disconnectGoogle = () =>
  call<GoogleLinkStatus>('DELETE', '/auth/social/google/link', undefined, { retry: false })

export async function accountSocialLinks(): Promise<AccountSocialLinks | null> {
  if (!(await socialOptions(apiUrl())).linkConfirmation) return null
  const listed = await call<Partial<AccountSocialLinks> & Pick<AccountSocialLinks, 'providers'>>(
    'GET',
    '/auth/social/account-links',
  )

  // A server from before removal of Apple and OIDC does not send `unlink`.
  return { providers: listed.providers, unlink: listed.unlink === true }
}

async function offeredProvider(provider: string, linked: boolean) {
  const offered = await accountSocialLinks()
  const option = offered?.providers.find((item) => item.provider === provider)

  if (!/^[a-z][a-z0-9-]*$/.test(provider) || !option || option.linked !== linked)
    throw buildAtlasError('This sign-in method is unavailable', 'provider_unavailable')

  return offered
}

export async function removeAccountSocialLink(provider: string) {
  if (!(await offeredProvider(provider, true))?.unlink)
    throw buildAtlasError('This server cannot remove this sign-in method', 'provider_unavailable')
  await call('DELETE', `/auth/social/account-links/${provider}`, undefined, { retry: false })
}

async function browserReturn(server: ReturnType<typeof createServer>, clientState: string) {
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          buildAtlasError('Connecting the sign-in method took too long', 'google_link_timeout'),
        ),
      LOGIN_TIMEOUT_MS,
    )

    onCallback(server, clientState, (hit) => {
      const failure = hit.params.get('error')
      const code = hit.params.get('code')

      clearTimeout(timer)
      if (failure || !code) {
        hit.respond(400, errorPage(t('The sign-in method was not connected.')))
        reject(
          buildAtlasError('The sign-in method was not connected', failure ?? 'google_link_failed'),
        )

        return
      }
      hit.respond(200, successHtml())
      resolve(code)
    })
  })
}

export function connectGoogle() {
  return connectThrough('/auth/social/google/link')
}

export async function connectAccountSocialLink(provider: string) {
  await offeredProvider(provider, false)

  return connectThrough(`/auth/social/account-links/${provider}`)
}

async function connectThrough(path: string): Promise<void> {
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
      `${path}/start`,
      { handle },
      { retry: false },
    )
    const returned = browserReturn(server, clientState)

    returned.catch(() => undefined)
    await shell.openExternal(url)
    const code = await returned

    await call('POST', `${path}/complete`, { handle, codeVerifier, code }, { retry: false })
  } finally {
    server.close()
  }
}
