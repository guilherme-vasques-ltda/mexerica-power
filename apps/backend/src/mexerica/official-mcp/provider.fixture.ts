import { createHash } from 'node:crypto'

import type { OAuthFetch } from './oauth'
import type { OfficialMcpProvider } from './providers'

/** The metadata a provider publishes when it matches what is fixed for it. */
export function metadataOf(provider: OfficialMcpProvider) {
  return {
    prm: { resource: provider.resource, authorization_servers: [provider.issuer] },
    as: {
      issuer: provider.issuer,
      authorization_endpoint: provider.authorize,
      token_endpoint: provider.token,
      registration_endpoint: provider.register,
      ...(provider.revoke ? { revocation_endpoint: provider.revoke } : {}),
      code_challenge_methods_supported: ['S256'],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none'],
      ...(provider.issInResponse ? { authorization_response_iss_parameter_supported: true } : {}),
    },
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/**
 * An OAuth 2.1 provider and MCP server in memory, for tests: DCR, PKCE S256, rotating refresh
 * tokens (a used one is refused), revocation, and an MCP endpoint that records the bearer.
 */
export function fakeProvider(provider: OfficialMcpProvider) {
  const meta = metadataOf(provider)
  const codes = new Map<string, { challenge: string; redirect: string; scope: string }>()
  const live = new Map<string, string>()
  const state = {
    meta,
    refreshCalls: 0,
    revoked: [] as string[],
    bearers: [] as string[],
    mcpBodies: [] as string[],
    grantScope: null as string | null,
    /** The account the token response names, when the provider names it. */
    sub: null as string | null,
    refreshAnswer: null as Response | null,
    refreshGate: null as Promise<void> | null,
    mcpStatus: 200,
    mcpAnswer: null as ((body: string, bearer: string) => Response) | null,
  }
  let serial = 0

  const fetchImpl = (async (url: string, init: Parameters<OAuthFetch>[1]) => {
    const body = init.body ?? ''

    if (url === provider.protectedResourceMetadata) return json(meta.prm)
    if (url === provider.authorizationServerMetadata) return json(meta.as)
    if (url === provider.register) {
      const sent = JSON.parse(body) as { redirect_uris: string[] }

      return json(
        {
          client_id: `client-${String(++serial)}`,
          redirect_uris: sent.redirect_uris,
          token_endpoint_auth_method: 'none',
        },
        201,
      )
    }
    const form = new URLSearchParams(typeof body === 'string' ? body : '')

    if (url === provider.revoke && form.has('token')) {
      const token = form.get('token') ?? ''

      state.revoked.push(token)
      live.delete(token)

      return new Response(null, { status: 200 })
    }
    if (url === provider.token) {
      if (form.get('resource') !== provider.resource) return json({ error: 'invalid_target' }, 400)
      if (form.get('grant_type') === 'authorization_code') {
        const code = codes.get(form.get('code') ?? '')

        codes.delete(form.get('code') ?? '')
        if (
          !code ||
          code.redirect !== form.get('redirect_uri') ||
          createHash('sha256')
            .update(form.get('code_verifier') ?? '')
            .digest('base64url') !== code.challenge
        )
          return json({ error: 'invalid_grant' }, 400)

        return issue(state.grantScope ?? code.scope)
      }
      state.refreshCalls += 1
      const refresh = form.get('refresh_token') ?? ''
      const scope = live.get(refresh)

      live.delete(refresh)
      if (state.refreshGate) await state.refreshGate
      if (state.refreshAnswer) return state.refreshAnswer.clone()
      if (scope === undefined) return json({ error: 'invalid_grant' }, 400)

      return issue(scope)
    }
    if (url === provider.resource) {
      state.bearers.push(new Headers(init.headers).get('authorization') ?? '')
      const sent = typeof body === 'string' ? body : new TextDecoder().decode(body)

      state.mcpBodies.push(sent)
      if (state.mcpAnswer) return state.mcpAnswer(sent, state.bearers.at(-1) ?? '')

      return json({ jsonrpc: '2.0', id: 1, result: { ok: true } }, state.mcpStatus)
    }

    return json({}, 404)
  }) as unknown as OAuthFetch

  function issue(scope: string) {
    const n = String(++serial)
    const refresh = `rt-${n}`

    live.set(refresh, scope)

    return json({
      access_token: `at-${n}`,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: 3600,
      scope,
      ...(state.sub === null ? {} : { sub: state.sub }),
    })
  }

  /** The person approves at the provider: what it sends back to the callback. */
  function approve(authorizeUrl: string) {
    const url = new URL(authorizeUrl)
    const code = `code-${String(++serial)}`

    codes.set(code, {
      challenge: url.searchParams.get('code_challenge') ?? '',
      redirect: url.searchParams.get('redirect_uri') ?? '',
      scope: url.searchParams.get('scope') ?? '',
    })

    return {
      code,
      state: url.searchParams.get('state') ?? '',
      ...(provider.issInResponse ? { iss: provider.issuer } : {}),
    }
  }

  return { fetch: fetchImpl, approve, state }
}
