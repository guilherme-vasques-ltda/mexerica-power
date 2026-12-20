// Computer accounts for the preview, fictional data; `&box=accounts` shows two, `&box=empty`
// a server whose provider takes accounts but has none yet, and `&membro=1` a non-administrator.
const limits = { maxRunning: 2, sizes: ['small', 'medium'], autoStopHours: 8, createsPerDay: 5 }

export function boxAccountsMocks(
  params: URLSearchParams,
): Record<string, (...args: never[]) => unknown> {
  const mode = params.get('box')

  if (mode !== 'accounts' && mode !== 'empty') return {}
  let accounts =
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
    mexericaBoxAccountBind: (_team: string, bind: { label: string; provider: string }) => {
      const account = {
        ...bind,
        id: `box-${String(accounts.length + 1)}`,
        limits,
        createdAt: '2026-12-20T00:00:00.000Z',
        keyRejected: false,
      }

      accounts = [...accounts, account]

      return Promise.resolve(account)
    },
    mexericaBoxAccountRemove: (_team: string, id: string) => {
      accounts = accounts.filter((account) => account.id !== id)

      return Promise.resolve()
    },
  }
}
