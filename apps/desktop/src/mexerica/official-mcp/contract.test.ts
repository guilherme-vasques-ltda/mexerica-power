import assert from 'node:assert/strict'
import { test } from 'node:test'

import { officialMcpAt } from '../../../shared/mexerica/official-mcp-hosts.ts'
import {
  OFFICIAL_MCP_IDS,
  isAuthorizeUrl,
  mediaConfirmation,
  mediaResult,
  mediaRoute,
  newInitiator,
  officialMcpCategory,
  officialMcpMissing,
  parseOfficialMcpList,
} from '../../../shared/mexerica/official-mcp.ts'
import { officialMcpError } from '../../../shared/mexerica/official-mcp-errors.ts'
import { LOOPBACK_IDS } from '../../../shared/mexerica/official-mcp-loopback.ts'

const atlasError = (code: string, message = 'x') => ({ code, message })

test('private media needs a current Titanos server and an opaque selection', () => {
  const provider = { id: 'titanos', name: 'Titanos', available: true, broadOnly: false }
  const list = (entry: object) =>
    parseOfficialMcpList({ version: 1, providers: [entry] })?.[0]?.privateMedia

  assert.equal(list(provider), undefined)
  assert.equal(list({ ...provider, privateMedia: true }), true)
  assert.equal(list({ ...provider, privateMedia: true, id: 'otto' }), undefined)
  const selection = '96988b72-af49-41b2-99e1-9130f9dd7125'
  const input = {
    teamId: 'team',
    connection: 'a'.repeat(24),
    botId: 'bot',
    selection,
    step: 'prepare',
    bytes: new Uint8Array(4),
  }

  assert.ok(mediaRoute(input).endsWith(`/bots/bot/media/${selection}/prepare`))
  assert.throws(() => mediaRoute({ ...input, botId: '../another' }))
  assert.throws(() => mediaRoute({ ...input, bytes: new Uint8Array(5242881) }))
  assert.throws(() => mediaConfirmation(`${selection}&next=other`))
  assert.equal(new URL(mediaConfirmation(selection)).search, `?media_upload=${selection}`)
  assert.throws(() => mediaResult({ status: 'completed', assetId: selection }, 'prepare'))
  assert.deepEqual(
    mediaResult({ status: 'completed', assetId: selection, raw: 'discard' }, selection),
    { status: 'completed', assetId: selection },
  )
})

const connection = {
  provider: 'otto',
  status: 'active',
  scopes: ['read'],
  botIds: ['bot-1'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}

test('a server added by address is an official connector only on its exact https host', () => {
  assert.equal(officialMcpAt('https://rankagents.app/mcp'), 'rankagents')
  assert.equal(officialMcpAt(' https://mcp.appconty.com/mcp?x=1 '), 'conty')
  assert.equal(officialMcpAt('https://mcp.bling.com.br/mcp'), 'bling')
  assert.equal(officialMcpAt('https://mcp.monid.ai/v1'), 'monid')
  assert.equal(officialMcpAt('https://mcp.clerk.com/mcp'), 'clerk')
  assert.equal(officialMcpAt('https://mcp.neon.tech/mcp?readonly=true'), 'neon')
  assert.equal(officialMcpAt('https://mcp.trello.com/v1'), 'trello')
  assert.equal(officialMcpAt('https://treg.to/mcp/'), 'treg')
  for (const address of [
    // Atlassian's server also has Jira and more: an address there is not taken for Confluence.
    'https://mcp.atlassian.com/v2/mcp',
    'http://rankagents.app/mcp',
    'https://rankagents.app.evil.example/mcp',
    'https://evil.example/rankagents.app',
    'https://rankagents.app@evil.example/mcp',
    'https://rankagents.app:8443/mcp',
    'npx rankagents.app',
  ])
    assert.equal(officialMcpAt(address), null, address)
})

test('the cards, ids and categories match the server contract', () => {
  assert.deepEqual(
    [...OFFICIAL_MCP_IDS],
    [
      'titanos',
      'otto',
      'visor',
      'higgsfield',
      'helium10',
      'junglescout',
      'conty',
      'himetrica',
      'dinzo',
      'keepa',
      'confluence',
      'rankagents',
      'bling',
      'monid',
      'clerk',
      'neon',
      'trello',
      'treg',
      'basecamp',
      'bitbucket',
      'mailchimp',
      'monday',
      'granola',
      'cal',
      'tally',
      'beehiiv',
      'googlesheets',
    ],
  )
  assert.deepEqual(OFFICIAL_MCP_IDS.map(officialMcpCategory), [
    'sales',
    'social',
    'finance',
    'media',
    'sales',
    'sales',
    'social',
    'research',
    'finance',
    'research',
    'document',
    'research',
    'sales',
    'research',
    'infrastructure',
    'infrastructure',
    'project-management',
    'research',
    'project-management',
    'source-control',
    'sales',
    'project-management',
    'meetings',
    'meetings',
    'document',
    'sales',
    'document',
  ])
})

test('Clerk shows only where the server lists it, and leaves the other cards alone', () => {
  const bling = { id: 'bling', name: 'Bling', available: true, broadOnly: false, connections: [] }
  const ids = (...providers: object[]) =>
    parseOfficialMcpList({ version: 1, providers })?.map(({ id }) => id)

  assert.deepEqual(ids(bling), ['bling'])
  assert.deepEqual(ids({ ...bling, id: 'clerk', name: 'Clerk' }, bling), ['bling', 'clerk'])
  assert.deepEqual(ids({ ...bling, id: 'a-later-service' }, bling), ['bling'])
})

test('Keepa is hidden unless the server offers it, without changing other cards', () => {
  const keepa = { id: 'keepa', name: 'Keepa', broadOnly: false, connections: [] }
  const dinzo = { id: 'dinzo', name: 'Dinzo', available: false, broadOnly: false }
  const fromServer = (available: boolean) =>
    parseOfficialMcpList({ version: 1, providers: [{ ...keepa, available }, dinzo] })

  assert.deepEqual(
    fromServer(false)?.map(({ id }) => id),
    ['dinzo'],
  )
  assert.deepEqual(
    fromServer(true)?.map(({ id }) => id),
    ['dinzo', 'keepa'],
  )
})

test('an existing Keepa account stays listed while unavailable, so it can be disconnected', () => {
  const account = {
    id: '0123456789abcdef01234567',
    name: 'Loja de exemplo',
    provider: 'keepa',
    status: 'active',
    scopes: ['mcp'],
    botIds: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
  const providers = parseOfficialMcpList({
    version: 1,
    providers: [
      { id: 'keepa', name: 'Keepa', available: false, broadOnly: false, connections: [account] },
    ],
  })

  assert.deepEqual(
    providers?.map(({ id, available, connections }) => ({
      id,
      available,
      accounts: connections?.map(({ id }) => id),
    })),
    [{ id: 'keepa', available: false, accounts: ['0123456789abcdef01234567'] }],
  )
})

test('an unavailable Keepa with an empty account list stays hidden', () => {
  const providers = parseOfficialMcpList({
    version: 1,
    providers: [
      { id: 'keepa', name: 'Keepa', available: false, broadOnly: false, connections: [] },
    ],
  })

  assert.deepEqual(providers, [])
})

test('Confluence and Trello show only when the server sends them, and other apps ignore an id they do not know', () => {
  const dinzo = { id: 'dinzo', name: 'Dinzo', available: true, broadOnly: false }
  const confluence = { ...dinzo, id: 'confluence', name: 'Confluence', connections: [] }
  const trello = { ...dinzo, id: 'trello', name: 'Trello', connections: [] }
  const ids = (...providers: object[]) =>
    parseOfficialMcpList({ version: 1, providers })?.map(({ id }) => id)

  assert.deepEqual(ids(dinzo), ['dinzo'])
  assert.deepEqual(ids(confluence, dinzo), ['dinzo', 'confluence'])
  assert.deepEqual(ids({ ...confluence, id: 'confluence-next' }, dinzo), ['dinzo'])
  assert.deepEqual(ids(trello, confluence, dinzo), ['dinzo', 'confluence', 'trello'])
})

test('the list keeps known providers in the app order, with their connection', () => {
  const list = parseOfficialMcpList({
    version: 1,
    providers: [
      { id: 'otto', name: 'Otto Doti', available: true, broadOnly: false, connection },
      { id: 'titanos', name: 'Titanos', available: false, broadOnly: false },
      { id: 'unknown', name: 'X', available: true, broadOnly: false },
      { id: 'helium10', name: 'Helium 10', available: true, broadOnly: true },
    ],
  })

  assert.deepEqual(
    list?.map(({ id }) => id),
    ['titanos', 'otto', 'helium10'],
  )
  assert.equal(list?.[1].connection?.botIds[0], 'bot-1')
  assert.equal(list?.[2].broadOnly, true)
})

test('several accounts come in order with their id and name; an older server sends one', () => {
  const one = { ...connection, provider: 'titanos', id: 'a'.repeat(24), name: 'Titanos' }
  const two = { ...one, id: 'b'.repeat(24), name: 'Loja Sul', botIds: [] }
  const list = parseOfficialMcpList({
    version: 1,
    providers: [
      {
        id: 'titanos',
        name: 'Titanos',
        available: true,
        broadOnly: false,
        connection: one,
        connections: [
          one,
          two,
          { ...two, id: 'not-an-id' },
          { ...two, id: 'c'.repeat(24), status: 'closing' },
          { ...two, id: 'd'.repeat(24), provider: 'otto' },
        ],
      },
      { id: 'otto', name: 'Otto Doti', available: true, broadOnly: false, connection },
    ],
  })

  assert.deepEqual(
    list?.[0].connections?.map(({ id, name }) => [id, name]),
    [
      ['a'.repeat(24), 'Titanos'],
      ['b'.repeat(24), 'Loja Sul'],
    ],
  )
  assert.equal(list?.[0].connection?.id, 'a'.repeat(24))
  assert.equal(list?.[1].connections, undefined)
  assert.equal(list?.[1].connection?.id, undefined)
  assert.equal(officialMcpError('official_mcp_too_many'), 'too_many')
})

test('a closing or malformed connection reads as none; another shape is no list', () => {
  const list = parseOfficialMcpList({
    version: 1,
    providers: [
      {
        id: 'otto',
        name: 'Otto Doti',
        available: true,
        broadOnly: false,
        connection: { ...connection, status: 'closing' },
      },
      {
        id: 'visor',
        name: 'Visor Finance',
        available: true,
        broadOnly: false,
        connection: { ...connection, provider: 'visor', botIds: 'bot-1' },
      },
    ],
  })

  assert.equal(list?.[0].connection, undefined)
  assert.equal(list?.[1].connection, undefined)
  assert.equal(parseOfficialMcpList({ version: 2, providers: [] }), null)
  assert.equal(parseOfficialMcpList(null), null)
})

test('only a 404 from an older server hides the cards', () => {
  assert.equal(officialMcpMissing(atlasError('route_not_found')), true)
  assert.equal(
    officialMcpMissing(atlasError('not_found', 'Route GET /teams/t/official-mcp not found')),
    true,
  )
  assert.equal(officialMcpMissing(atlasError('not_found', 'Team not found')), false)
  assert.equal(officialMcpMissing(atlasError('internal_error')), false)
  assert.equal(officialMcpMissing({ message: 'fetch failed' }), false)
})

test('errors map to what the person is told', () => {
  assert.equal(officialMcpError('access_denied'), 'cancelled')
  assert.equal(officialMcpError('official_mcp_not_ready'), 'expired')
  assert.equal(officialMcpError('official_mcp_broad_consent'), 'broad_consent')
  assert.equal(officialMcpError('official_mcp_one_project'), 'one_project')
  assert.equal(officialMcpError('official_mcp_unavailable'), 'unavailable')
  assert.equal(officialMcpError('official_mcp_provider_changed'), 'failed')
  assert.equal(officialMcpError(undefined), 'failed')
})

test('each initiator is fresh base64url within the server bounds', () => {
  const a = newInitiator()
  const b = newInitiator()

  assert.match(a, /^[A-Za-z0-9_-]{32,128}$/u)
  assert.notEqual(a, b)
})

test("only an https sign-in page on the provider's own host opens", () => {
  assert.equal(
    isAuthorizeUrl('titanos', 'https://www.titanos.com.br/api/mcp/oauth/authorize?x=1'),
    true,
  )
  assert.equal(isAuthorizeUrl('helium10', 'https://members.helium10.com/authhub/x'), true)
  assert.equal(isAuthorizeUrl('titanos', 'https://members.helium10.com/authhub/x'), false)
  assert.equal(isAuthorizeUrl('titanos', 'https://www.titanos.com.br.evil.example/a'), false)
  assert.equal(isAuthorizeUrl('titanos', 'https://user@www.titanos.com.br/a'), false)
  assert.equal(isAuthorizeUrl('titanos', 'https://www.titanos.com.br:8443/a'), false)
  assert.equal(isAuthorizeUrl('titanos', 'http://www.titanos.com.br/a'), false)
  assert.equal(isAuthorizeUrl('titanos', 'file:///etc/passwd'), false)
  assert.equal(isAuthorizeUrl('titanos', 42), false)
  assert.equal(isAuthorizeUrl('conty', 'https://mcp.appconty.com/authorize'), true)
  assert.equal(isAuthorizeUrl('himetrica', 'https://app.himetrica.com/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('dinzo', 'https://api.dinzo.com.br/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('rankagents', 'https://rankagents.app/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('rankagents', 'https://www.rankagents.app/oauth/authorize'), false)
  assert.equal(isAuthorizeUrl('confluence', 'https://auth.atlassian.com/authorize?x=1'), true)
  assert.equal(isAuthorizeUrl('confluence', 'https://acme.atlassian.net/authorize'), false)
  assert.equal(isAuthorizeUrl('bling', 'https://mcp.bling.com.br/authorize'), true)
  assert.equal(isAuthorizeUrl('bling', 'https://www.bling.com.br/authorize'), false)
  assert.equal(isAuthorizeUrl('monid', 'https://clerk.app.monid.ai/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('monid', 'https://monid.ai/oauth/authorize'), false)
  assert.equal(isAuthorizeUrl('clerk', 'https://clerk.clerk.com/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('clerk', 'https://dashboard.clerk.com/oauth/authorize'), false)
  assert.equal(isAuthorizeUrl('neon', 'https://mcp.neon.tech/api/authorize'), true)
  assert.equal(isAuthorizeUrl('neon', 'https://neon.tech/api/authorize'), false)
  assert.equal(isAuthorizeUrl('trello', 'https://auth.atlassian.com/authorize?x=1'), true)
  assert.equal(isAuthorizeUrl('trello', 'https://trello.com/authorize'), false)
  assert.equal(isAuthorizeUrl('treg', 'https://treg.to/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('treg', 'https://www.treg.to/oauth/authorize'), false)
  assert.equal(
    isAuthorizeUrl('basecamp', 'https://app.basecamp.com/oauth/authorizations/new'),
    true,
  )
  assert.equal(isAuthorizeUrl('bitbucket', 'https://auth.atlassian.com/authorize'), true)
  assert.equal(isAuthorizeUrl('mailchimp', 'https://oauth.mailchimp.com/oauth2/authorize'), true)
  assert.equal(isAuthorizeUrl('monday', 'https://auth.monday.com/oauth2/authorize'), true)
  assert.equal(isAuthorizeUrl('granola', 'https://mcp-auth.granola.ai/oauth2/authorize'), true)
  assert.equal(isAuthorizeUrl('cal', 'https://mcp.cal.com/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('tally', 'https://api.tally.so/oauth/authorize'), true)
  assert.equal(isAuthorizeUrl('beehiiv', 'https://mcp.beehiiv.com/authorize'), true)
  assert.equal(isAuthorizeUrl('conty', 'https://api.dinzo.com.br/oauth/authorize'), false)
  assert.equal(isAuthorizeUrl('himetrica', 'https://www.himetrica.com/oauth/authorize'), false)
})

test('only Bling returns the browser to the computer that started the sign-in', () => {
  assert.deepEqual([...LOOPBACK_IDS], ['bling'])
})
