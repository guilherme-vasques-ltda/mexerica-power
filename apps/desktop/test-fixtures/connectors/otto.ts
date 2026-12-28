// An Otto account for the preview, fictional data; `&otto=accounts` shows it.
export const ottoMocks = (params: URLSearchParams) => ({
  mexericaOttoList: () =>
    Promise.resolve(
      params.get('otto') === 'accounts'
        ? {
            available: true,
            botAccess: true,
            maxAccounts: 10,
            accounts: [
              {
                id: 'otto-1',
                name: 'Otto',
                status: 'active',
                accountName: 'Ana Exemplo',
                accountEmail: 'ana@exemplo.com.br',
                networks: [
                  { network: 'x', status: 'active', name: 'Ana Exemplo', handle: 'ana_exemplo' },
                  {
                    network: 'linkedin',
                    status: 'expired',
                    name: 'Ana Exemplo',
                    handle: 'anaexemplo',
                  },
                  {
                    network: 'threads',
                    status: 'active',
                    name: 'Ana Exemplo',
                    handle: 'ana.exemplo',
                  },
                ],
                pages: [{ id: '1001', name: 'Pomar Doces' }],
                canPublish: true,
                botIds: ['bot-anuncios'],
                newBots: false,
                createdAt: '2026-12-19T12:00:00.000Z',
              },
            ],
          }
        : { available: true, botAccess: true, maxAccounts: 10, accounts: [] },
    ),
})
