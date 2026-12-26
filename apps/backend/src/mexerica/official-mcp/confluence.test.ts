import { describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { providerAvailable } from './availability'
import { confluenceGate, confluenceTools } from './confluence'
import { grantOf, verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'

import type { OAuthFetch } from './oauth'

const provider = OFFICIAL_MCP_PROVIDERS.confluence
const ISSUER = 'https://auth.atlassian.com/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'

/** What mcp.atlassian.com and auth.atlassian.com published on 2026-12-24, only the fields read here. */
const published = {
  resource: {
    resource: 'https://mcp.atlassian.com/v2/mcp',
    authorization_servers: [ISSUER],
    bearer_methods_supported: ['header'],
  },
  server: {
    issuer: ISSUER,
    authorization_endpoint: 'https://auth.atlassian.com/authorize',
    token_endpoint: 'https://auth.atlassian.com/oauth/token',
    registration_endpoint: `${ISSUER}/dcr/register`,
    revocation_endpoint: 'https://auth.atlassian.com/oauth/revoke',
    code_challenge_methods_supported: ['S256'],
    grant_types_supported: ['authorization_code', 'client_credentials', 'refresh_token'],
    response_types_supported: ['code', 'token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
  },
}
const serving = (server: object = published.server) =>
  (async (url: string) => {
    if (url === 'https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp')
      return Response.json(published.resource)

    return url ===
      'https://auth.atlassian.com/.well-known/oauth-authorization-server/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'
      ? Response.json(server)
      : Response.json({}, { status: 404 })
  }) as OAuthFetch

const READ = 'read:confluence:agent-interface'
const SEARCH = 'search:confluence:agent-interface'
const WRITE = 'write:confluence:agent-interface'

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const call = (name: string, args: object = {}) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
})
const checked = (name: string) => checkBody(provider, bytes(call(name)))

describe('Confluence provider', () => {
  test('matches the published discovery and refuses a moved endpoint', async () => {
    await verifyProvider(provider, serving())
    await expect(
      verifyProvider(
        provider,
        serving({ ...published.server, token_endpoint: 'https://evil.example/token' }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  test('asks to read, search and write Confluence, and refuses a grant with anything more', () => {
    const granted = (scope: string) =>
      grantOf({ access_token: 'a', token_type: 'Bearer', scope }, provider.scopes)

    expect(provider.scopes).toEqual([READ, SEARCH, WRITE, 'offline_access'])
    expect(granted(`${READ} ${WRITE}`).scopes).toEqual([READ, WRITE])
    for (const extra of [
      'read:jira:agent-interface',
      'search:rovo:agent-interface',
      'read:trello:agent-interface',
    ])
      expect(() => granted(`${READ} ${extra}`)).toThrow()
  })

  test('Confluence tools may be called; Jira, generic runners and unknown tools are refused', () => {
    for (const name of ['getConfluenceContent', 'searchConfluence', 'listConfluenceSpaces'])
      expect(checked(name)).toEqual({ allowed: true, calls: 1 })
    for (const name of ['createConfluenceContent', 'createConfluenceComment'])
      expect(checked(name)).toEqual({ allowed: true, calls: 1, writes: true })
    for (const name of [
      'search',
      'searchAtlassian',
      'discover',
      'executeRead',
      'executeWrite',
      'executeDestructive',
      'getJiraIssue',
      'getGraphContext',
      'deleteConfluenceContent',
      'getConfluenceSomethingNew',
    ])
      expect(checked(name).allowed).toBe(false)
  })

  test('is offered by default, and left out by a list without it or by the common switch', () => {
    const publicUrl = config.agent.publicBackendUrl
    const settings = {
      ...config.mexericaOfficialMcp,
      enabled: true,
      encryptionKey: '11'.repeat(32),
      encryptionKeyId: 'test',
    }

    config.agent.publicBackendUrl = 'https://api.example.test'
    try {
      expect(providerAvailable(provider, { ...settings, providers: [] })).toBe(true)
      expect(providerAvailable(provider, { ...settings, providers: [], enabled: false })).toBe(
        false,
      )
      expect(providerAvailable(provider, { ...settings, providers: ['conty'] })).toBe(false)
      expect(providerAvailable(provider, { ...settings, providers: ['confluence'] })).toBe(true)
    } finally {
      config.agent.publicBackendUrl = publicUrl
    }
  })
})

describe('Confluence confirmations', () => {
  const who = { userId: 'not-an-id', sessionId: 'bot' }
  const ask = async (
    body: unknown,
    answer: 'approved' | 'rejected' | 'unanswered' = 'approved',
    scopes = [READ, SEARCH, WRITE],
  ) => {
    const lines: string[] = []
    const stopped = await confluenceGate(who, bytes(body), scopes, async (_, line) => {
      lines.push(line)

      return answer
    })

    return { lines, said: stopped ? await stopped.text() : null }
  }

  test('reading, searching and common writing open no card', async () => {
    for (const name of ['getConfluenceContent', 'searchConfluence', 'updateConfluenceContent'])
      expect(await ask(call(name))).toEqual({ lines: [], said: null })
  })

  test('public links, permissions and credits always ask, showing all that is sent', async () => {
    for (const name of [
      'enableConfluencePublicLink',
      'disableConfluencePublicLink',
      'addConfluenceContentPermissions',
      'removeConfluenceContentPermissions',
      'replaceConfluenceContentPermissions',
      'setConfluenceContentRestrictionState',
      'createConfluenceInfographicForPage',
      'editConfluenceInfographicForPage',
      'createConfluenceMauiApp',
      'editConfluenceMauiApp',
    ]) {
      const { lines, said } = await ask(call(name, { contentId: '123' }))

      expect(said).toBeNull()
      expect(lines).toHaveLength(1)
      expect(lines[0]).toEndWith('{"contentId":"123"}')
    }
  })

  test('a no, no answer, a batch and a request too long to show send nothing', async () => {
    const link = call('enableConfluencePublicLink')

    expect((await ask(link, 'rejected')).said).toContain('did not approve')
    expect((await ask(link, 'unanswered')).said).toContain('nobody answered')
    for (const body of [[link], call('createConfluenceMauiApp', { prompt: 'a'.repeat(2001) })]) {
      const { lines, said } = await ask(body)

      expect(lines).toEqual([])
      expect(said).toContain('Not done')
    }
  })

  test('an account connected only to read keeps reading, and is told to connect again', async () => {
    const reader = [READ, 'offline_access']

    expect((await ask(call('getConfluenceContent'), 'approved', reader)).said).toBeNull()
    for (const name of ['searchConfluence', 'createConfluenceContent'])
      expect((await ask(call(name), 'approved', reader)).said).toContain('connect it again')
  })

  test('the Bot is shown only the Confluence tools its account may use', async () => {
    const names = [
      'getConfluenceContent',
      'createConfluenceContent',
      'getJiraIssue',
      'executeWrite',
    ]
    const listed = async (scopes: string[]) => {
      const message = { jsonrpc: '2.0', id: 1, result: { tools: names.map((name) => ({ name })) } }
      const answer = new Response(`event: message\ndata: ${JSON.stringify(message)}\n\n`, {
        headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' },
      })
      const body = bytes({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      const shown = await confluenceTools(answer, body, scopes)

      expect(shown.headers.get('mcp-session-id')).toBe('s1')
      const { result } = (await shown.json()) as { result: { tools: { name: string }[] } }

      return result.tools.map(({ name }) => name)
    }

    expect(await listed([READ, WRITE])).toEqual(['getConfluenceContent', 'createConfluenceContent'])
    expect(await listed([READ])).toEqual(['getConfluenceContent'])
  })
})
