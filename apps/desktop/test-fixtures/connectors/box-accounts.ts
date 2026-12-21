import type {
  BoxAccount,
  BoxAccountBind,
  BoxAccountChange,
} from '../../shared/mexerica/box-accounts'

// Computer accounts for the preview, fictional data; `&box=accounts` shows two, `&box=empty`
// a server whose provider takes accounts but has none yet, and `&membro=1` a non-administrator.
const limits = { maxRunning: 2, sizes: ['small', 'medium'], autoStopHours: 8, createsPerDay: 5 }

export function boxAccountsMocks(
  params: URLSearchParams,
): Record<string, (...args: never[]) => unknown> {
  const mode = params.get('box')

  if (mode !== 'accounts' && mode !== 'empty') return {}
  let nextId = 3
  let accounts: BoxAccount[] =
    mode === 'accounts'
      ? [
          {
            id: 'box-1',
            provider: 'exemplo',
            label: 'Equipe',
            limits,
            createdAt: '2026-12-18T00:00:00.000Z',
            keyRejected: false,
          },
          {
            id: 'box-2',
            provider: 'exemplo',
            label: 'Design',
            limits: { ...limits, maxRunning: 1, sizes: [] },
            createdAt: '2026-12-19T00:00:00.000Z',
            keyRejected: true,
          },
        ]
      : []
  const providers = [{ id: 'exemplo', costNotice: 'auto_recharge', usdCap: false }]

  return {
    atlasListTeamMembers: () =>
      Promise.resolve([
        {
          id: 'u1',
          name: 'Ana Exemplo',
          username: 'ana',
          email: 'ana@exemplo.com.br',
          role: params.get('membro') === '1' ? 'EDITOR' : 'ADMINISTRATOR',
        },
      ]),
    mexericaBoxAccountsList: () => Promise.resolve({ providers, accounts }),
    mexericaBoxAccountBind: (_team: string, { label, provider, limits }: BoxAccountBind) => {
      const account: BoxAccount = {
        label,
        provider,
        id: `box-${String(nextId++)}`,
        limits,
        createdAt: '2026-12-20T00:00:00.000Z',
        keyRejected: false,
      }

      accounts = [...accounts, account]

      return Promise.resolve(account)
    },
    mexericaBoxAccountChange: (_team: string, id: string, change: BoxAccountChange) => {
      const { label, limits, apiKey } = change
      const existing = accounts.find((account) => account.id === id)

      if (!existing) return Promise.reject(new Error('No such fictional account'))
      const account = {
        ...existing,
        label: label ?? existing.label,
        limits: limits ?? existing.limits,
        keyRejected: apiKey ? false : existing.keyRejected,
      }

      accounts = accounts.map((row) => (row.id === id ? account : row))

      return Promise.resolve(account)
    },
    mexericaBoxAccountRemove: (_team: string, id: string) => {
      accounts = accounts.filter((account) => account.id !== id)

      return Promise.resolve()
    },
  }
}
