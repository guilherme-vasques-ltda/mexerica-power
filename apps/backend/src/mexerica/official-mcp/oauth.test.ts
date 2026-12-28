import { describe, expect, test } from 'bun:test'

import {
  OfficialMcpOAuthError,
  authorizeUrl,
  exchangeCode,
  grantOf,
  refreshGrant,
  registerClient,
  revokeGrant,
  verifyProvider,
} from './oauth'
import { checkBody } from './policy'
import { metadataOf } from './provider.fixture'
import { OFFICIAL_MCP_PROVIDERS, OFFICIAL_MCP_PROVIDER_IDS, isClassified } from './providers'

import type { OAuthFetch } from './oauth'
import type { OfficialMcpProvider } from './providers'

const titanos = OFFICIAL_MCP_PROVIDERS.titanos
const helium = OFFICIAL_MCP_PROVIDERS.helium10
const { conty, himetrica, dinzo, monid, treg } = OFFICIAL_MCP_PROVIDERS

const json = (body: unknown, status = 200) => Response.json(body, { status })

function serving(
  provider: OfficialMcpProvider,
  change: (meta: ReturnType<typeof metadataOf>) => void = () => {},
) {
  const meta = metadataOf(provider)

  change(meta)

  return (async (url: string) => {
    if (url === provider.protectedResourceMetadata) return json(meta.prm)
    if (url === provider.authorizationServerMetadata) return json(meta.as)

    return json({}, 404)
  }) as OAuthFetch
}

const sent =
  (fetchImpl: (url: string, init: { body?: string }) => Response): OAuthFetch =>
  async (url, init) =>
    fetchImpl(url, init)

describe('provider catalog', () => {
  test('every provider is fixed to https endpoints and asks for read access only by default', () => {
    for (const id of OFFICIAL_MCP_PROVIDER_IDS) {
      const provider = OFFICIAL_MCP_PROVIDERS[id]

      for (const url of [
        provider.resource,
        ...(id === 'googlesheets' ? [] : [provider.protectedResourceMetadata!]),
        provider.authorizationServerMetadata,
        provider.authorize,
        provider.token,
        ...(id === 'googlesheets' ? [] : [provider.register!]),
        ...(provider.revoke ? [provider.revoke] : []),
      ])
        expect(new URL(url).protocol).toBe('https:')
      expect(
        provider.scopes.filter((scope) => /:(write|invoke|execute|run|call)$/u.test(scope)),
        // Treg's runs only behind the card of treg/tools.ts.
      ).toEqual(provider.id === 'treg' ? ['treg:call'] : [])
    }
  })

  test('providers whose tools are not published stay unclassified, so they cannot be offered', () => {
    expect(
      OFFICIAL_MCP_PROVIDER_IDS.filter((id) => !isClassified(OFFICIAL_MCP_PROVIDERS[id])),
    ).toEqual(['otto', 'visor', 'higgsfield'])
  })
})

describe('verifyProvider', () => {
  test('accepts the published metadata that matches what is fixed', async () => {
    await verifyProvider(titanos, serving(titanos))
    await verifyProvider(helium, serving(helium))
  })

  test('pins the published resource, sign-in, and revocation contracts for the new providers', async () => {
    const providers = [
      {
        provider: conty,
        resource: 'https://mcp.appconty.com/mcp',
        authorize: 'https://mcp.appconty.com/authorize',
        revoke: 'https://mcp.appconty.com/token',
      },
      {
        provider: himetrica,
        resource: 'https://app.himetrica.com/api/v1/mcp',
        authorize: 'https://app.himetrica.com/oauth/authorize',
        revoke: 'https://app.himetrica.com/oauth/revoke',
      },
      {
        provider: dinzo,
        resource: 'https://api.dinzo.com.br/mcp',
        authorize: 'https://api.dinzo.com.br/oauth/authorize',
        revoke: null,
      },
      {
        provider: monid,
        resource: 'https://mcp.monid.ai/v1',
        authorize: 'https://clerk.app.monid.ai/oauth/authorize',
        revoke: 'https://clerk.app.monid.ai/oauth/token/revoke',
      },
      {
        provider: treg,
        resource: 'https://treg.to/mcp/',
        authorize: 'https://treg.to/oauth/authorize',
        revoke: 'https://treg.to/oauth/revoke',
      },
    ]

    for (const { provider, ...published } of providers) {
      expect(provider).toMatchObject(published)
      await verifyProvider(provider, serving(provider))
    }
    await expect(
      verifyProvider(
        dinzo,
        serving(dinzo, ({ as }) => {
          as.revocation_endpoint = 'https://api.dinzo.com.br/oauth/revoke'
        }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  const refusals: [string, (meta: ReturnType<typeof metadataOf>) => void][] = [
    [
      'another resource',
      (m) => {
        m.prm.resource = 'https://evil.example/mcp'
      },
    ],
    [
      'an issuer it does not name',
      (m) => {
        m.prm.authorization_servers = ['https://evil.example']
      },
    ],
    [
      'a swapped issuer',
      (m) => {
        m.as.issuer = 'https://evil.example'
      },
    ],
    [
      'a moved token endpoint',
      (m) => {
        m.as.token_endpoint = 'https://evil.example/token'
      },
    ],
    [
      'no S256',
      (m) => {
        m.as.code_challenge_methods_supported = ['plain']
      },
    ],
    [
      'no public clients',
      (m) => {
        m.as.token_endpoint_auth_methods_supported = ['client_secret_basic']
      },
    ],
    [
      'iss no longer sent',
      (m) => {
        delete (m.as as Record<string, unknown>).authorization_response_iss_parameter_supported
      },
    ],
  ]

  for (const [name, change] of refusals) {
    test(`refuses ${name}`, async () => {
      await expect(verifyProvider(titanos, serving(titanos, change))).rejects.toBeInstanceOf(
        OfficialMcpOAuthError,
      )
    })
  }

  test('refuses a redirect instead of following it', async () => {
    const redirect = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example' },
      })) as OAuthFetch

    await expect(verifyProvider(titanos, redirect)).rejects.toMatchObject({ kind: 'rejected' })
  })
})

describe('registerClient', () => {
  test('registers a public client for one exact callback', async () => {
    let body: Record<string, unknown> = {}
    const id = await registerClient(
      titanos,
      'https://api.example.test/official-mcp/callback/titanos',
      sent((_, init) => {
        body = JSON.parse(init.body ?? '{}') as Record<string, unknown>

        return json({ client_id: 'client-1', token_endpoint_auth_method: 'none' }, 201)
      }),
    )

    expect(id).toBe('client-1')
    expect(body.token_endpoint_auth_method).toBe('none')
    expect(body.redirect_uris).toEqual(['https://api.example.test/official-mcp/callback/titanos'])
  })

  test('refuses a confidential client or another callback', async () => {
    for (const answer of [
      { client_id: 'c', token_endpoint_auth_method: 'client_secret_basic' },
      { client_id: 'c', redirect_uris: ['https://evil.example/cb'] },
      { nothing: true },
    ])
      await expect(
        registerClient(
          titanos,
          'https://a.test/cb',
          sent(() => json(answer, 201)),
        ),
      ).rejects.toBeInstanceOf(OfficialMcpOAuthError)
  })
})

describe('authorizeUrl', () => {
  test('binds PKCE S256, the resource and the read scopes', () => {
    const url = new URL(
      authorizeUrl(helium, {
        clientId: 'c',
        redirectUri: 'https://a.test/cb',
        state: 's',
        verifier: 'v'.repeat(43),
      }),
    )

    expect(url.origin + url.pathname).toBe(helium.authorize)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('resource')).toBe(helium.resource)
    expect(url.searchParams.get('scope')).toBe('mcp:tools')
    expect(url.searchParams.get('code_challenge')).not.toBe('v'.repeat(43))
  })
})

describe('grantOf', () => {
  test('keeps a bearer grant within the scopes asked', () => {
    expect(
      grantOf(
        {
          access_token: 'a.b',
          token_type: 'Bearer',
          expires_in: 60,
          refresh_token: 'r',
          scope: 'mcp:tools',
        },
        ['mcp:tools'],
        undefined,
        0,
      ),
    ).toEqual({ accessToken: 'a.b', refreshToken: 'r', expiresAt: 60_000, scopes: ['mcp:tools'] })
  })

  test('refuses scopes beyond the request, other token types and malformed tokens', () => {
    for (const body of [
      { access_token: 'a', token_type: 'Bearer', scope: 'mcp:read mcp:payments:write' },
      { access_token: 'a', token_type: 'mac' },
      { access_token: 'a b', token_type: 'Bearer' },
      { token_type: 'Bearer' },
    ])
      expect(() => grantOf(body, ['mcp:read'])).toThrow(OfficialMcpOAuthError)
  })

  test('a refresh that names no new refresh token keeps the previous one', () => {
    expect(
      grantOf({ access_token: 'n', token_type: 'bearer' }, ['mcp:tools'], {
        refreshToken: 'old',
        scopes: ['mcp:tools'],
      }),
    ).toMatchObject({ refreshToken: 'old', expiresAt: null })
  })
})

describe('refreshGrant', () => {
  const grant = { accessToken: 'a', refreshToken: 'r', expiresAt: 0, scopes: ['mcp:tools'] }

  test('renewal never widens an old grant or drops scopes when the catalog changes', async () => {
    const scope = 'media:library:read'
    const answer = sent(() => json({ access_token: 'new', token_type: 'Bearer', scope }))
    const input = { clientId: 'c', grant: { ...grant, scopes: [scope] } }

    expect((await refreshGrant(titanos, input, answer)).scopes).toEqual([scope])
    await expect(
      refreshGrant({ ...titanos, scopes: [scope] }, { clientId: 'c', grant }, answer),
    ).rejects.toMatchObject({ kind: 'rejected' })
  })

  test('invalid_grant makes the grant unusable', async () => {
    await expect(
      refreshGrant(
        helium,
        { clientId: 'c', grant },
        sent(() => json({ error: 'invalid_grant' }, 400)),
      ),
    ).rejects.toMatchObject({ kind: 'invalid_grant' })
  })

  test('a lost answer or a server error is ambiguous, so it is never repeated blindly', async () => {
    const lost = (async () => {
      throw new Error('socket hang up')
    }) as OAuthFetch

    await expect(refreshGrant(helium, { clientId: 'c', grant }, lost)).rejects.toMatchObject({
      kind: 'ambiguous',
    })
    await expect(
      refreshGrant(
        helium,
        { clientId: 'c', grant },
        sent(() => json({}, 502)),
      ),
    ).rejects.toMatchObject({
      kind: 'ambiguous',
    })
  })
})

describe('Treg grants', () => {
  const answer = (scope?: string) =>
    sent(() =>
      json({
        access_token: 'at',
        refresh_token: 'rt',
        token_type: 'Bearer',
        expires_in: 3600,
        ...(scope === undefined ? {} : { scope }),
      }),
    )
  const code = {
    clientId: 'c',
    redirectUri: 'https://api.example.test/cb',
    code: 'x',
    verifier: 'v',
  }
  const grant = {
    accessToken: 'old',
    refreshToken: 'rt-old',
    expiresAt: 0,
    scopes: ['treg:catalog', 'treg:read'],
  }

  for (const scope of ['treg:catalog treg:call treg:read', 'treg:catalog treg:read']) {
    test(`sign-in and renewal keep what was granted: ${scope}`, async () => {
      expect((await exchangeCode(treg, code, answer(scope))).scopes).toEqual(scope.split(' '))
      const held = { clientId: 'c', grant: { ...grant, scopes: scope.split(' ') } }

      expect((await refreshGrant(treg, held, answer(scope))).scopes).toEqual(scope.split(' '))
    })
  }

  // Treg reads a token that names no scope as holding all three, the paid one included.
  for (const [name, scope] of [
    ['a scope that was not asked', 'treg:catalog treg:call treg:read treg:table'],
    ['only a scope that was not asked', 'treg:identity'],
    ['an empty scope', ''],
    ['a blank scope', ' '],
    ['no scope named', undefined],
  ] as const) {
    test(`refuses ${name}, at sign-in and at renewal`, async () => {
      await expect(exchangeCode(treg, code, answer(scope))).rejects.toMatchObject({
        kind: 'overreach',
      })
      await expect(
        refreshGrant(treg, { clientId: 'c', grant }, answer(scope)),
      ).rejects.toMatchObject({ kind: 'overreach' })
    })
  }

  for (const [name, body, refused] of [
    [
      'an unreadable scope',
      { access_token: 'at', refresh_token: 'rt', token_type: 'Bearer', scope: null },
      { accessToken: 'at', refreshToken: 'rt' },
    ],
    [
      'a refresh token of another shape',
      { access_token: 'at', refresh_token: 7, token_type: 'Bearer', scope: 'treg:read' },
      { accessToken: 'at', refreshToken: null },
    ],
    ['no readable token', { access_token: 7, token_type: 'Bearer', scope: 'treg:read' }, undefined],
  ] as const) {
    test(`refuses ${name}, keeping what can be revoked`, async () => {
      const error = (await refreshGrant(
        treg,
        { clientId: 'c', grant },
        sent(() => json(body)),
      ).catch((caught: unknown) => caught)) as OfficialMcpOAuthError

      expect(error.kind).toBe('overreach')
      if (refused) expect(error.refused).toMatchObject(refused)
      else expect(error.refused).toBeUndefined()
    })
  }

  test('a refused grant is kept for revocation only, out of what a log would print', async () => {
    const error = (await exchangeCode(treg, code, answer('treg:identity')).catch(
      (caught: unknown) => caught,
    )) as OfficialMcpOAuthError

    expect(error.refused).toMatchObject({ accessToken: 'at', refreshToken: 'rt' })
    expect(Object.keys(error)).not.toContain('refused')
    expect(JSON.stringify(error)).not.toContain('rt')
    expect(error.message).toBe('Official MCP authorization failed (overreach)')
  })
})

describe('grants at every other provider', () => {
  const others = OFFICIAL_MCP_PROVIDER_IDS.filter((id) => id !== 'treg' && id !== 'googlesheets')
  const code = {
    clientId: 'c',
    redirectUri: 'https://api.example.test/cb',
    code: 'x',
    verifier: 'v',
  }
  const answer = (scope?: string) =>
    sent(() =>
      json({
        access_token: 'at',
        refresh_token: 'rt',
        token_type: 'Bearer',
        ...(scope !== undefined && { scope }),
      }),
    )

  test('Treg and Google Sheets ask for the exact grant', () => {
    expect(OFFICIAL_MCP_PROVIDER_IDS.filter((id) => OFFICIAL_MCP_PROVIDERS[id].exactGrant)).toEqual(
      ['treg', 'googlesheets'],
    )
  })

  for (const id of others)
    test(`${id}: a wider grant is only refused, and an unnamed scope is what was asked`, async () => {
      const provider = OFFICIAL_MCP_PROVIDERS[id]
      const scopes = [...provider.scopes]
      const grant = { accessToken: 'old', refreshToken: 'rt-old', expiresAt: 0, scopes }
      const signIn = (scope?: string) => exchangeCode(provider, code, answer(scope))
      const renew = (scope?: string) =>
        refreshGrant(provider, { clientId: 'c', grant }, answer(scope))

      for (const ask of [signIn, renew]) {
        const error: unknown = await ask([...scopes, 'extra:write'].join(' ')).catch(
          (caught: unknown) => caught,
        )

        expect(error).toMatchObject({ kind: 'rejected' })
        expect((error as OfficialMcpOAuthError).refused).toBeUndefined()
        expect((await ask()).scopes).toEqual(scopes)
        expect((await ask('')).scopes).toEqual([])
      }
    })
})

describe('revokeGrant', () => {
  test('revokes the refresh and the access token and reports a failure', async () => {
    const hints: string[] = []
    const ok = await revokeGrant(
      helium,
      {
        clientId: 'c',
        grant: { accessToken: 'a', refreshToken: 'r', expiresAt: null, scopes: [] },
      },
      sent((_, init) => {
        hints.push(new URLSearchParams(init.body).get('token_type_hint') ?? '')

        return new Response(null, { status: 200 })
      }),
    )

    expect(ok).toBe(true)
    expect(hints).toEqual(['refresh_token', 'access_token'])
    expect(
      await revokeGrant(
        helium,
        {
          clientId: 'c',
          grant: { accessToken: 'a', refreshToken: null, expiresAt: null, scopes: [] },
        },
        sent(() => json({}, 500)),
      ),
    ).toBe(false)
  })
})

describe('checkBody', () => {
  const body = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
  const call = (name: string, args: Record<string, unknown> = {}, id = 1) => ({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
  })

  test('negotiating, listing and classified read calls pass', () => {
    expect(
      checkBody(helium, body({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })),
    ).toEqual({ allowed: true, calls: 0 })
    expect(
      checkBody(helium, body({ jsonrpc: '2.0', method: 'notifications/initialized' })),
    ).toEqual({ allowed: true, calls: 0 })
    expect(checkBody(helium, body({ jsonrpc: '2.0', id: 2, method: 'tools/list' }))).toEqual({
      allowed: true,
      calls: 0,
    })
    expect(checkBody(helium, body(call('get_listing_score')))).toEqual({ allowed: true, calls: 1 })
  })

  test('an unclassified tool, another method or an unreadable body is refused', () => {
    expect(checkBody(helium, body(call('delete_everything', {}, 7)))).toEqual({
      allowed: false,
      id: 7,
    })
    expect(
      checkBody(
        helium,
        body({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'x' } }),
      ),
    ).toEqual({ allowed: false, id: 3 })
    expect(
      checkBody(
        helium,
        new TextEncoder().encode(
          '{"jsonrpc":"2.0","id":1,"method":"tools/list","method":"tools/call"}',
        ),
      ),
    ).toEqual({ allowed: false, id: null })
    expect(checkBody(helium, new TextEncoder().encode('not json'))).toEqual({
      allowed: false,
      id: null,
    })
  })

  test('a batch is one decision', () => {
    expect(
      checkBody(helium, body([call('get_listing_score'), call('delete_everything', {}, 2)])),
    ).toEqual({ allowed: false, id: null })
  })

  test('the three new catalogs only forward classified reads, not writes or individual analytics', () => {
    for (const [provider, read, denied] of [
      [conty, 'listar_campanhas', ['criar_campanha', 'enviar_mensagem']],
      [himetrica, 'get_analytics', ['create_funnel', 'update_funnel', 'get_visitor']],
      [dinzo, 'listar_faturas', ['criar_meta', 'criar_conta', 'editar_emprestimo']],
    ] as const) {
      expect(checkBody(provider, body(call(read)))).toEqual({ allowed: true, calls: 1 })
      for (const name of denied) {
        expect(checkBody(provider, body(call(name, { readOnlyHint: true })))).toEqual({
          allowed: false,
          id: 1,
        })
      }
    }
  })

  test('Monid looks up the catalog and balance, and nothing that spends reaches it', () => {
    expect(monid.scopes).toEqual(['openid', 'offline_access', 'user:org:read'])
    for (const name of monid.readTools)
      expect(checkBody(monid, body(call(name)))).toEqual({ allowed: true, calls: 1 })
    for (const name of [
      'monid_run',
      'monid_topup',
      'monid_redeem_promo_code',
      'monid_release_resource',
      'monid_dispute',
      'monid_stop_run',
      'monid_get_run',
      'monid_list_runs',
      'monid_list_resources',
      'monid_get_resource',
      'monid_list_resource_events',
    ])
      expect(checkBody(monid, body(call(name, { readOnlyHint: true })))).toEqual({
        allowed: false,
        id: 1,
      })
  })

  test('Treg looks up the catalog and balance, and nothing that spends reaches it', () => {
    expect(treg.scopes).toEqual(['treg:catalog', 'treg:call', 'treg:read'])
    for (const name of [...treg.readTools].filter((each) => each !== 'call_result'))
      expect(checkBody(treg, body(call(name)))).toEqual({ allowed: true, calls: 1 })
    for (const name of ['call', 'call_media', 'hub_create', 'hub_update', 'review', 'call_result'])
      expect(checkBody(treg, body(call(name, { readOnlyHint: true })))).toEqual({
        allowed: false,
        id: 1,
      })
  })

  test('every tool Treg publishes is either a free lookup or refused', () => {
    // src/treg/mcp.py at superdesigndev/treg: each tool and the scope it needs.
    const published = {
      'treg:catalog': [
        'catalog_search',
        'catalog_get',
        'catalog_request',
        'feedback',
        'review',
        'mark',
      ],
      'treg:read': ['balance', 'my_tools', 'resources_list', 'hub_mine', 'call_result'],
      'treg:call': ['call', 'call_media', 'hub_create', 'hub_update', 'task_status'],
    }
    const passing = Object.values(published)
      .flat()
      .filter((name) => checkBody(treg, body(call(name, { call_id: 'c1' }))).allowed)

    expect(new Set(passing)).toEqual(new Set(treg.readTools))
    // Checking a use already paid for is the only one there that spends nothing.
    expect(published['treg:call'].filter((name) => treg.readTools.has(name))).toEqual([
      'task_status',
    ])
    for (const args of [{}, { call_id: '' }, { call_id: 7 }, { limit: 50 }])
      expect(checkBody(treg, body(call('call_result', args))).allowed).toBe(false)
  })

  test('Treg: a paid call cannot ride on a lookup, another spelling or another method', () => {
    const paid = { endpoint_id: 'example.paid', max_cost_usd: 1 }

    for (const refused of [
      [call('catalog_search'), call('call', paid, 2)],
      call('Call', paid),
      call(' call', paid),
      call('call:free', paid),
      call('catalog_call_read', paid),
      call('catalog_call_write', paid),
      { jsonrpc: '2.0', method: 'tools/call', params: { name: 'call', arguments: paid } },
      { jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'skill://example' } },
      { jsonrpc: '2.0', id: 1, method: 'prompts/get', params: { name: 'example' } },
    ])
      expect(checkBody(treg, body(refused))).toMatchObject({ allowed: false })
  })

  test("Titanos' dispatcher runs only a read tool", () => {
    expect(checkBody(titanos, body(call('titanos_call_tool', { name: 'list_brands' })))).toEqual({
      allowed: true,
      calls: 1,
    })
    expect(
      checkBody(titanos, body(call('titanos_call_tool', { name: 'create_brand' }))),
    ).toMatchObject({ allowed: false })
    expect(
      checkBody(titanos, body(call('titanos_call_tool', { name: 'titanos_call_tool' }))),
    ).toMatchObject({ allowed: false })
    expect(checkBody(titanos, body(call('create_listing')))).toMatchObject({ allowed: false })
  })
})
