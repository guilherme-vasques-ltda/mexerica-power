// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { visibleWorkspaceName } from '../../mexerica/workspace-name'

import type { PersonalCredential } from '../../types'
import type { ReactNode } from 'react'

// The login is styled, so split one sentence around it.
const CONNECTED_AS = t('Connected as {login}').split('{login}')

/**
 * The accounts connected for one provider, each with a Disconnect of its own. One the provider
 * refused says so and offers Reconnect, which signs in again over the same account.
 */
export function PersonalAccountLines({
  accounts,
  busy,
  canAddMore,
  displayNames,
  extraAction,
  onDisconnect,
  onReconnect,
  onConnectAnother,
}: {
  accounts: PersonalCredential[]
  busy: boolean
  canAddMore: boolean
  displayNames?: readonly { id: string; displayName: string }[]
  extraAction?: (id: string) => ReactNode
  onDisconnect: (account: PersonalCredential) => void
  onReconnect: (account: PersonalCredential) => void
  onConnectAnother: () => void
}) {
  return (
    <div className="t-collapse" data-open={accounts.length > 0}>
      <div className="t-collapse-inner">
        {accounts.map((account) => {
          const displayName = displayNames?.find(({ id }) => id === account.id)?.displayName
          const reconnect = account.available === false || account.status === 'reconnect_required'

          return (
            <div key={account.id} className="mt-1.5 flex flex-wrap items-center gap-2">
              <p className="flex min-w-0 flex-[1_1_10rem] flex-wrap items-baseline text-[12.5px] text-secondary">
                <span className="min-w-0 flex-[1_1_4rem] truncate" title={account.login}>
                  {displayName && <span className="font-medium text-main">{displayName} · </span>}
                  {reconnect ? (
                    <span className="font-medium text-main">{account.login}</span>
                  ) : (
                    <>
                      {CONNECTED_AS[0]}
                      <span className="font-medium text-main">{account.login}</span>
                      {CONNECTED_AS[1]}
                    </>
                  )}
                  {visibleWorkspaceName(account.workspaceName) && ` · ${account.workspaceName}`}
                </span>
                {account.available === false && (
                  <span className="whitespace-pre-wrap"> · {t('Unavailable')}</span>
                )}
                {account.status === 'reconnect_required' && (
                  <span className="whitespace-pre-wrap text-warning">
                    {' '}
                    · {t('Reconnect required')}
                  </span>
                )}
              </p>
              {extraAction?.(account.id)}
              {account.status === 'reconnect_required' && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  aria-label={t('Reconnect {name}', { name: account.login })}
                  onClick={() => onReconnect(account)}
                >
                  {t('Reconnect')}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                aria-label={t('Disconnect {name}', { name: account.login })}
                onClick={() => onDisconnect(account)}
              >
                {t('Disconnect')}
              </Button>
            </div>
          )
        })}
        {canAddMore && accounts.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="mt-2"
            disabled={busy}
            onClick={onConnectAnother}
          >
            {t('Connect another account')}
          </Button>
        )}
      </div>
    </div>
  )
}
