import { Cloud } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'

import { BoxAccountForm } from './BoxAccountForm'
import {
  boxAccountsDescription,
  boxAccountsName,
  costNoticeText,
  limitsText,
  providerName,
} from './copy'
import { useBindBoxAccount, useChangeBoxAccount, useRemoveBoxAccount } from './use-box-accounts'

import type { BoxAccount, BoxAccountsState } from '../../../shared/mexerica/box-accounts'
import type { AccountView } from '../connector-accounts/types'

const logo = (size: number) => (
  <LogoFrame size={size}>
    {(inner) => <Cloud aria-hidden className="text-secondary" size={inner} strokeWidth={1.75} />}
  </LogoFrame>
)

/**
 * Computer accounts in Integrations: the team's accounts with each provider, the limits the Bot
 * works within on each, and, for an administrator, connecting, changing and removing them.
 */
export function BoxAccountsPage({
  teamId,
  state,
  admin: adminOverride,
}: {
  teamId: string
  state: BoxAccountsState
  /** For previews and tests; the page reads the person's role otherwise. */
  admin?: boolean
}) {
  const role = useTeamRole(teamId)
  const admin = adminOverride ?? role === 'ADMINISTRATOR'
  const bind = useBindBoxAccount(teamId)
  const change = useChangeBoxAccount(teamId)
  const remove = useRemoveBoxAccount(teamId)
  const [editing, setEditing] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<BoxAccount | null>(null)
  const [formKey, setFormKey] = useState(0)
  const providerOf = (id: string) => state.providers.find((provider) => provider.id === id)
  const accounts = state.accounts.map((account): AccountView => {
    const notice = costNoticeText(providerOf(account.provider))

    return {
      key: account.id,
      name: account.label,
      detail: providerName(account.provider),
      status: account.keyRejected
        ? {
            text: t('The provider stopped taking this key. Paste a new one under Change.'),
            attention: true,
          }
        : { text: t('Connected') },
      ...(admin
        ? {
            actions: (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-label={t('Change {name}', { name: account.label })}
                onClick={() => setEditing(account.id)}
              >
                {t('Change')}
              </Button>
            ),
            disconnect: { onClick: () => setLeaving(account) },
          }
        : {}),
      extra:
        editing === account.id ? (
          <BoxAccountForm
            providers={state.providers}
            account={account}
            busy={change.isPending}
            onCancel={() => setEditing(null)}
            onSubmit={({ label, apiKey, limits }) =>
              change.mutate(
                {
                  id: account.id,
                  change: { label, limits, ...(apiKey ? { apiKey } : {}) },
                },
                { onSuccess: () => setEditing(null) },
              )
            }
          />
        ) : (
          <div className="space-y-1 text-[12.5px] text-secondary">
            {limitsText(account.limits).map((line) => (
              <p key={line}>{line}</p>
            ))}
            {notice && <p className="text-tertiary">{notice}</p>}
          </div>
        ),
    }
  })

  return (
    <ConnectorAccountsPage
      logo={logo(40)}
      smallLogo={logo(28)}
      name={boxAccountsName()}
      description={boxAccountsDescription()}
      notice={
        state.providers.length === 0 && (
          <div className="plugin-notice" role="status">
            <p>{t('No provider on this server takes a team account yet.')}</p>
          </div>
        )
      }
      accounts={accounts}
      bots={[]}
      empty={t('No account connected yet.')}
      footnote={t(
        'Within these limits, the Bot creates a computer without asking. If a limit is exceeded or there is no account, it asks for confirmation. If no one is present, it does not create a computer.',
      )}
    >
      {admin && state.providers.length > 0 && editing === null && (
        <BoxAccountForm
          key={formKey}
          providers={state.providers}
          busy={bind.isPending}
          onSubmit={(draft) =>
            bind.mutate(draft, { onSuccess: () => setFormKey((key) => key + 1) })
          }
        />
      )}
      {!admin && (
        <p className="text-[12px] text-tertiary">
          {t('Only an administrator can connect, change or remove an account.')}
        </p>
      )}
      <ConfirmDialog
        open={leaving !== null}
        title={t('Remove {name}?', { name: leaving?.label ?? '' })}
        description={t(
          'Bots stop creating computers on this account. The key still works at the provider: delete it there if you will not use it again.',
        )}
        confirmLabel={t('Remove')}
        destructive
        onConfirm={() => {
          if (leaving) remove.mutate({ id: leaving.id, label: leaving.label })
          setLeaving(null)
        }}
        onClose={() => setLeaving(null)}
      />
    </ConnectorAccountsPage>
  )
}
