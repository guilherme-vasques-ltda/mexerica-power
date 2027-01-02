import { queryKeys } from '../../lib/query/keys'

/** Whether the server offers the Vault password, and whether it is set and opened here. */
export const vaultPasswordQuery = (userId: string) => ({
  queryKey: [...queryKeys.vault(userId), 'password'],
  queryFn: () => window.api.vaultPasswordStatus(),
})
