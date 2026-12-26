import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'

import { providerAvailable } from './availability'
import { clientFor } from './clients'
import { filterListedTools } from './filter-listed-tools'
import { authorizeUrl, exchangeCode, refreshGrant, registerClient, verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { sheetsAllowed, sheetsTool } from './sheets'

const provider = OFFICIAL_MCP_PROVIDERS.googlesheets
const original = config.mexericaOfficialMcp
const base = config.agent.publicBackendUrl
const clientId = 'fixture-agent'
const redirectUri = 'https://api.example.test/official-mcp/callback/googlesheets'
const scope = 'openid https://www.googleapis.com/auth/spreadsheets'
const input = { clientId, redirectUri, verifier: 'v'.repeat(43), code: 'fixture' }
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const who = { userId: 'owner', sessionId: 'bot' }

afterEach(() => {
  config.mexericaOfficialMcp = original
  config.agent.publicBackendUrl = base
})

test('only the preconfigured agent client can start Sheets, with PKCE and offline consent', async () => {
  config.agent.publicBackendUrl = 'https://api.example.test'
  const settings = {
    ...original,
    providers: [],
    enabled: true,
    encryptionKey: '11'.repeat(32),
    sheetsClientId: clientId,
    sheetsClientSecret: 'fixture',
  }

  config.mexericaOfficialMcp = settings
  expect(providerAvailable(provider)).toBe(true)
  expect(providerAvailable(provider, { ...settings, sheetsClientSecret: undefined })).toBe(false)
  expect(providerAvailable(provider, { ...settings, providers: ['trello'] })).toBe(false)
  expect(await clientFor(provider, redirectUri)).toBe(clientId)
  await expect(
    registerClient(provider, redirectUri, async () => {
      throw new Error('no DCR')
    }),
  ).rejects.toMatchObject({ kind: 'metadata' })
  const url = new URL(authorizeUrl(provider, { ...input, state: 'state' }))

  expect(url.origin).toBe('https://accounts.google.com')
  expect(url.searchParams.get('scope')).toBe(scope)
  expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  expect(url.searchParams.get('access_type')).toBe('offline')
  expect(url.searchParams.get('include_granted_scopes')).toBe('false')
  expect(url.searchParams.has('client_secret')).toBe(false)
  await expect(verifyProvider(provider, async () => Response.json({}))).rejects.toMatchObject({
    kind: 'metadata',
  })
})

test('the exchange and renewal refuse missing, read-only or additional scopes', async () => {
  config.mexericaOfficialMcp = {
    ...original,
    sheetsClientId: clientId,
    sheetsClientSecret: 'fixture',
  }
  const answer = (granted?: string) => async (url: string) =>
    url === 'https://openidconnect.googleapis.com/v1/userinfo'
      ? Response.json({ sub: 'example' })
      : Response.json({
          token_type: 'Bearer',
          access_token: 'test',
          refresh_token: 'refresh',
          scope: granted,
          expires_in: 3600,
        })
  const grant = await exchangeCode(provider, input, answer(scope))

  expect((await refreshGrant(provider, { clientId, grant }, answer(scope))).scopes).toEqual(
    scope.split(' '),
  )
  for (const invalid of [
    undefined,
    '',
    `${scope}.readonly`,
    `${scope} https://www.googleapis.com/auth/drive`,
  ]) {
    await expect(exchangeCode(provider, input, answer(invalid))).rejects.toMatchObject({
      kind: 'overreach',
    })
    await expect(
      refreshGrant(provider, { clientId, grant }, answer(invalid)),
    ).rejects.toMatchObject({ kind: 'overreach' })
  }
})

test('the list, policy and approval gate allow only reads and literal row appends', async () => {
  const names = [
    'get_values',
    'append_values',
    'update_formulas',
    'update_spreadsheet',
    'batch_clear_values',
  ]
  const list = bytes({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  const reply = await filterListedTools(
    Response.json({ jsonrpc: '2.0', id: 1, result: { tools: names.map((name) => ({ name })) } }),
    list,
    sheetsTool,
  )

  expect(await reply.json()).toMatchObject({
    result: { tools: [{ name: 'get_values' }, { name: 'append_values' }] },
  })
  const target = { spreadsheetId: 'example', range: 'Sales!A1:B5' }
  const call = (name: string, args: unknown) =>
    bytes({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })

  for (const name of names)
    expect(checkBody(provider, call(name, target)).allowed).toBe(sheetsTool(name))
  const ask = async () => true

  expect(await sheetsAllowed(who, call('get_values', target), [], ask)).toBe(false)
  for (const invalid of [
    { values: [[' =SUM(A1)']] },
    { values: [['x'.repeat(2100)]] },
    { values: [[]] },
    { values: [[2]], extra: true },
  ])
    expect(
      await sheetsAllowed(
        who,
        call('append_values', { ...target, ...invalid }),
        scope.split(' '),
        ask,
      ),
    ).toBe(false)
})
