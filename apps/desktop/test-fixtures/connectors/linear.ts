// Fictional Linear accounts for the preview: `&linear=empty` (or no param) shows the three ways
// to connect, `&linear=accounts` two accounts with Bots and actions, and `&linear=oauth-off` a
// server where the sign-in door is off, `&linear=no-door` a server with no way to connect at all. A pasted key connects, a Bot or action change, a rename
// and a disconnect are kept in memory. `lin_api_invalida` fails as Linear refusing the key.
import { accountMocks } from './accounts'
import { bots } from './official'

const ALL = ['read', 'create', 'edit', 'comment']

const refuse = (code: string) =>
  new Error(
    `Error invoking remote method: __ATLAS_API_ERROR__${JSON.stringify({ code, message: '' })}`,
  )

type Row = {
  id: string
  source: 'key' | 'oauth' | 'workspace'
  name: string
  linearUser: string | null
  organization: { name: string; urlKey: string | null } | null
  tokenTail: string | null
  status: 'active' | 'reconnect'
  canManage: boolean
  bots: { botId: string; verbs: string[] }[]
  newBots: string[]
  createdAt: string
}

const seeded = (): Row[] => [
  {
    id: 'key:0123456789abcdef01234567',
    source: 'key',
    name: 'Acme',
    linearUser: 'ana@pomar.example',
    organization: { name: 'Acme', urlKey: 'acme' },
    tokenTail: 'X9z1',
    status: 'active',
    canManage: true,
    bots: [{ botId: bots[0]!.sessionId, verbs: ['read', 'create'] }],
    newBots: [...ALL],
    createdAt: '2026-12-19T00:00:00.000Z',
  },
  {
    id: 'oauth:cred1',
    source: 'oauth',
    name: 'Pessoal',
    linearUser: 'ana@pomar.example',
    organization: { name: 'Pomar', urlKey: 'pomar' },
    tokenTail: null,
    status: 'active',
    canManage: true,
    bots: [{ botId: bots[0]!.sessionId, verbs: ['read', 'edit'] }],
    newBots: [],
    createdAt: '2026-12-19T00:00:00.000Z',
  },
]

const teamSeeded = (): Row[] => [
  {
    id: 'workspace:abcdefabcdefabcdefabcdef',
    source: 'workspace',
    name: 'Linear da equipe',
    linearUser: 'ana@pomar.example',
    organization: { name: 'Acme', urlKey: 'acme' },
    tokenTail: null,
    status: 'active',
    canManage: true,
    bots: [
      { botId: bots[0]!.sessionId, verbs: ['read', 'edit'] },
      { botId: bots[1]!.sessionId, verbs: ['read', 'create', 'edit', 'comment'] },
    ],
    newBots: [...ALL],
    createdAt: '2026-12-19T00:00:00.000Z',
  },
]

export function linearMocks(params: URLSearchParams) {
  const mode = params.get('linear')
  const role = params.get('membro') === '1' ? 'EDITOR' : 'ADMINISTRATOR'
  let accounts = mode === 'accounts' ? seeded() : mode === 'team' ? teamSeeded() : []
  let names: Record<
    string,
    { id: string; displayName: string; name: string | null; revision: number; editable: boolean }[]
  > = {
    personal: [{ id: 'cred1', displayName: 'Pessoal', name: null, revision: 1, editable: true }],
    team:
      mode === 'team'
        ? [
            {
              id: 'abcdefabcdefabcdefabcdef',
              displayName: 'Linear da equipe',
              name: null,
              revision: 1,
              editable: true,
            },
          ]
        : [],
  }
  const oauthOff = mode === 'oauth-off'
  const capabilities = {
    accounts: true,
    keys: mode !== 'no-door',
    oauth: !oauthOff && mode !== 'no-door',
    workspace: !oauthOff && mode !== 'no-door',
    grants: true,
    tools: true,
    projectLinks: true,
    links: true,
  }
  const find = (id: string) => accounts.find((each) => each.id === id)!
  const status = () => ({ version: 1, enabled: true, capabilities, accounts })

  return {
    atlasListTeamMembers: () =>
      Promise.resolve([
        {
          id: 'u1',
          name: 'Ana Exemplo',
          email: 'ana@exemplo.com.br',
          username: 'ana',
          role,
          joinedAt: '2026-12-01T00:00:00.000Z',
        },
      ]),
    mexericaLinearList: () => Promise.resolve(status()),
    mexericaLinearConnectKey: (_team: string, key: string) => {
      if (key === 'lin_api_invalida') throw refuse('linear_key_invalid')
      if (key === 'lin_api_sem_cifra') throw refuse('linear_unavailable')
      if (accounts.length >= 10) throw refuse('linear_too_many')
      const created: Row = {
        id: 'key:fedcba9876543210fedcba98',
        source: 'key',
        name: 'Pessoal',
        linearUser: 'ana@pomar.example',
        organization: { name: 'Pomar', urlKey: 'pomar' },
        tokenTail: key.slice(-4),
        status: 'active',
        canManage: true,
        bots: [],
        newBots: [...ALL],
        createdAt: new Date().toISOString(),
      }

      accounts = [...accounts.filter((each) => each.id !== created.id), created]

      return Promise.resolve(created)
    },
    mexericaLinearRenameKey: (_team: string, id: string, name: string | null) => {
      const account = find(`key:${id}`)

      account.name = name ?? 'Linear'

      return Promise.resolve(account)
    },
    mexericaLinearDisconnectKey: (_team: string, id: string) => {
      accounts = accounts.filter((each) => each.id !== `key:${id}`)

      return Promise.resolve()
    },
    mexericaLinearSetBot: (_team: string, id: string, botId: string, verbs: string[]) => {
      const account = find(id)

      account.bots = [...account.bots.filter((each) => each.botId !== botId), { botId, verbs }]

      return Promise.resolve(account)
    },
    mexericaLinearSetNewBots: (_team: string, id: string, verbs: string[]) => {
      const account = find(id)

      account.newBots = verbs

      return Promise.resolve(account)
    },
    atlasConnectionNames: (target: { kind: string; service?: string }) =>
      target.service === 'linear'
        ? Promise.resolve(names[target.kind] ?? [])
        : accountMocks.atlasConnectionNames(),
    atlasRenameConnection: (
      target: { kind: string; service?: string },
      change: { id: string; name: string | null },
    ) => {
      if (target.service !== 'linear') return Promise.resolve()
      names = {
        ...names,
        [target.kind]: (names[target.kind] ?? []).map((row) =>
          row.id === change.id ? { ...row, displayName: change.name ?? 'Linear' } : row,
        ),
      }
      const account = accounts.find((each) => each.id.endsWith(`:${change.id}`))

      if (account) account.name = change.name ?? 'Linear'

      return Promise.resolve()
    },
    atlasStartPersonalCredential: () =>
      Promise.resolve({ authorizeUrl: 'https://linear.app/', state: 'preview' }),
    atlasStartLinearOAuth: () => Promise.resolve({ ok: true }),
    atlasCancelLinearOAuth: () => Promise.resolve(),
    atlasDeletePersonalCredential: (_provider: string, _team: string, id: string) => {
      accounts = accounts.filter((each) => each.id !== `oauth:${id}`)

      return Promise.resolve()
    },
    atlasUnbindLinear: (_team: string, id: string) => {
      accounts = accounts.filter((each) => each.id !== `workspace:${id}`)

      return Promise.resolve()
    },
  }
}
