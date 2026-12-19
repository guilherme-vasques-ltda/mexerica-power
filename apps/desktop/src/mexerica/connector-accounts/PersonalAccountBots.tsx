import { AccountBots } from './ConnectorAccountsPage'
import { useOwnBots } from './use-own-bots'
import { usePolicyAccess } from './use-policy-access'

import type { PersonalCredential } from '../../types'

/**
 * Under a service's own accounts: each account's Bots, allowed one by one, as on every other
 * connector page. An account the Bots' permissions do not list shows nothing.
 */
export function PersonalAccountBots({
  teamId,
  accounts,
}: {
  teamId: string
  accounts: PersonalCredential[]
}) {
  const bots = useOwnBots(teamId)
  const access = usePolicyAccess(teamId, accounts.length > 0 ? bots : [])
  const listed = accounts.filter(({ id }) => access.knows(`personal:${id}`))

  if (listed.length === 0) return null

  return (
    <div className="mt-4 space-y-4">
      {listed.map((account) => (
        <div key={account.id} className="space-y-1">
          {listed.length > 1 && (
            <p className="text-[13px] font-medium text-main">{account.login}</p>
          )}
          <AccountBots
            account={{ name: account.login, access: access.accessFor(`personal:${account.id}`) }}
            bots={bots}
          />
        </div>
      ))}
      {access.confirm}
    </div>
  )
}
