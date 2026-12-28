// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { INLINE_LINK } from '../../components/ui/inline-link'
import { toast } from '../../components/ui/toast'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { GoogleCatalogAccounts } from '../../mexerica/composio/CatalogPersonal'
import { PersonalAccountBots } from '../../mexerica/connector-accounts/PersonalAccountBots'
import { useDirectGoogleAccounts } from '../../mexerica/composio/use-catalog'
import { usePersonalConnectionNames } from '../../mexerica/connection-name-surfaces'
import { GithubAccountRules } from '../../mexerica/github-account-rules/GithubAccountRules'
import { GmailAccountRename } from '../../mexerica/GmailAccountRename'
import { canConnectGoogle } from '../../mexerica/google-direct-oauth'
import { refreshGmailAccounts, useGmailAccounts } from '../../mexerica/use-gmail-accounts'
import { isGoogle, isTeamScoped } from '../../types'
import { needsTeamGoogleClient } from '../settings/googleClient'
import { PersonalAccountLines } from '../settings/PersonalAccountLines'
import {
  MULTI_ACCOUNT_PROVIDERS,
  credentialsFor,
  disconnectCopy,
} from '../settings/personalAccounts'
import { connectPersonalCredential, nameOf } from '../settings/personalCredentials'
import { useAdminName } from '../settings/useAdminName'

import { usePersonalCredentials } from './use-personal-credentials'

import type { PersonalCredential, PersonalCredentialProvider } from '../../types'

/** A Google account waits for the team's OAuth client: admins can add it, everyone else asks one. */
function GoogleClientHint({
  teamId,
  onOpenTeamSettings,
}: {
  teamId: string
  onOpenTeamSettings: () => void
}) {
  const role = useTeamRole(teamId)
  const isAdmin = role === 'ADMINISTRATOR'
  const admin = useAdminName(teamId, role !== undefined && !isAdmin)

  return (
    <p className="mt-1 text-[12px] text-secondary">
      {admin
        ? t('Needs a Google OAuth client. Ask {name} to add one in Team settings.', { name: admin })
        : t('Needs a Google OAuth client in Team settings.')}
      {isAdmin && (
        <>
          {' · '}
          <button type="button" className={INLINE_LINK} onClick={onOpenTeamSettings}>
            {t('Open Team settings')}
          </button>
        </>
      )}
    </p>
  )
}

function disconnectDescription(account: PersonalCredential | null): string | undefined {
  if (!account) return undefined

  switch (disconnectCopy(account.provider)) {
    case 'account':
      return t(
        '{login} is disconnected and its grant is revoked at the provider. Your other accounts stay connected. Bots and tasks that used {login} may need to pick another account.',
        { login: account.login },
      )
    case 'google':
      return t(
        'Your Bots and tasks will no longer have access. Google revokes the grant once neither Gmail nor Google Drive is connected.',
      )
    case 'neutral':
      return t('{login} is disconnected. Bots and tasks that used it lose access.', {
        login: account.login,
      })
  }
}

/**
 * The member's own accounts for one service, shown in its detail: each account has its own
 * Disconnect, and GitHub and Linear can connect another account beside the first.
 */
export function PersonalAccountManager({
  teamId,
  provider,
  onOpenTeamSettings,
}: {
  teamId: string
  provider: PersonalCredentialProvider
  onOpenTeamSettings: () => void
}) {
  const { credentials, googleClient, refresh } = usePersonalCredentials(teamId)
  const namedGmail = useGmailAccounts(teamId, provider === 'gmail')
  const [busy, setBusy] = useState(false)
  const [disconnecting, setDisconnecting] = useState<PersonalCredential | null>(null)
  const name = nameOf(provider)
  const accounts = credentialsFor(credentials, provider, teamId)
  const listed = useDirectGoogleAccounts(teamId, accounts)
  const hasUsableAccount = accounts.some((account) => account.available !== false)
  const named = usePersonalConnectionNames(
    teamId,
    provider,
    accounts.map(({ id }) => id),
    provider !== 'gmail' || namedGmail === null,
  )
  const canConnect = !isGoogle(provider) || canConnectGoogle(googleClient)
  const needsTeamClient = !hasUsableAccount && needsTeamGoogleClient(provider, googleClient)

  async function connect() {
    setBusy(true)
    try {
      await connectPersonalCredential(provider, teamId)
    } finally {
      setBusy(false)
    }
  }

  async function disconnect({ id }: PersonalCredential) {
    let removedId: string | undefined

    setBusy(true)
    try {
      const { revoked } = await api.atlasDeletePersonalCredential(
        provider,
        isTeamScoped(provider) ? teamId : undefined,
        id,
      )

      removedId = id
      if (revoked) toast.success(t('{name} disconnected', { name }))
      else {
        toast.error(
          t('{name} disconnected here', { name }),
          t(
            'Google did not confirm the access was removed. You can also remove it at myaccount.google.com/permissions.',
          ),
        )
      }
    } catch (err) {
      toast.apiError(t('Could not disconnect {name}', { name }), err)
    } finally {
      await refresh(removedId).finally(() => setBusy(false))
      if (provider === 'gmail') void refreshGmailAccounts(teamId)
    }
  }

  return (
    <div>
      {accounts.length === 0 ? (
        <Button
          type="button"
          size="sm"
          disabled={busy || !canConnect}
          onClick={() => void connect()}
        >
          {t('Connect')}
        </Button>
      ) : (
        <PersonalAccountLines
          accounts={listed}
          busy={busy}
          canAddMore={
            canConnect &&
            (!hasUsableAccount || Boolean(namedGmail) || MULTI_ACCOUNT_PROVIDERS.includes(provider))
          }
          displayNames={namedGmail?.accounts ?? named?.displayNames}
          extraAction={
            namedGmail
              ? (id) => {
                  const account = namedGmail.accounts.find((row) => row.id === id)

                  return account && <GmailAccountRename account={account} teamId={teamId} />
                }
              : named?.extraAction
          }
          onDisconnect={setDisconnecting}
          onReconnect={() => void connect()}
          onConnectAnother={() => void connect()}
        />
      )}
      <PersonalAccountBots teamId={teamId} accounts={accounts} />
      {provider === 'github' && accounts.length > 0 && <GithubAccountRules teamId={teamId} />}
      {accounts.length > 0 && <GoogleCatalogAccounts teamId={teamId} provider={provider} />}
      {needsTeamClient && (
        <GoogleClientHint teamId={teamId} onOpenTeamSettings={onOpenTeamSettings} />
      )}
      {!canConnect && !needsTeamClient && (
        <p className="mt-1 text-[12px] text-secondary">{t('Not configured on this server yet')}</p>
      )}
      <ConfirmDialog
        open={disconnecting !== null}
        title={t('Disconnect {name}', { name })}
        description={disconnectDescription(disconnecting)}
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={() => (disconnecting ? disconnect(disconnecting) : undefined)}
        onClose={() => setDisconnecting(null)}
      />
    </div>
  )
}
