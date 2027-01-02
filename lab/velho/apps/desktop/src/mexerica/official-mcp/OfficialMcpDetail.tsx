import { CopyableValue } from '../../views/bind-account/shared'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'
import { useOwnBots } from '../connector-accounts/use-own-bots'
import { NewAccountBots } from '../composio/NewAccountBots'

import { officialMcpDescription, officialMcpStep } from './copy'
import { OfficialMcpLogo } from './logos/OfficialMcpLogo'
import { TurnOnRequest } from './TurnOnRequest'
import { useAccountViews } from './use-account-views'

import type {
  OfficialMcpConnection,
  OfficialMcpProvider,
} from '../../../shared/mexerica/official-mcp'
import type { OfficialMcpCardsState } from './use-official-mcp-cards'

/**
 * An official connector's page: each account of the person with its name, the Bots allowed on it
 * and its own disconnect, and connecting another account. On a server with one account per
 * provider it shows that one, without names, Bots or another account.
 */
export function OfficialMcpDetail({
  state,
  provider,
}: {
  state: OfficialMcpCardsState
  provider: OfficialMcpProvider
}) {
  const bots = useOwnBots(state.teamId)
  const [leaving, setLeaving] = useState<OfficialMcpConnection | null>(null)
  const [asking, setAsking] = useState(false)
  const several = provider.connections !== undefined
  const accounts = provider.connections ?? (provider.connection ? [provider.connection] : [])
  const connecting =
    provider.id === 'keepa' && state.connecting?.id === provider.id ? state.connecting : undefined
  const views = useAccountViews(state, provider, accounts, connecting?.target, setLeaving, bots)
  const asks = several && provider.botAccess === true
  const shown = provider.available || accounts.length > 0
  const writes =
    provider.privateMedia ||
    [
      'confluence',
      'neon',
      'trello',
      'basecamp',
      'bitbucket',
      'mailchimp',
      'monday',
      'granola',
      'cal',
      'tally',
      'beehiiv',
      'googlesheets',
    ].includes(provider.id)
  const step = officialMcpStep(provider.id)
  const withStep = (text: string) => (step ? `${text} ${step}` : text)

  return (
    <ConnectorAccountsPage
      logo={
        <LogoFrame size={40}>
          {(inner) => <OfficialMcpLogo id={provider.id} size={inner} />}
        </LogoFrame>
      }
      smallLogo={
        <LogoFrame size={28}>
          {(inner) => <OfficialMcpLogo id={provider.id} size={inner} />}
        </LogoFrame>
      }
      name={provider.name}
      description={
        provider.privateMedia
          ? `${t('Your Bots')}: ${t('Read only')} · ${t('Private upload')}: ${t('Only you')}`
          : officialMcpDescription(provider.id)
      }
      notice={
        !provider.available ? (
          <TurnOnRequest name={provider.name} />
        ) : (
          provider.redirectUri && (
            <div className="min-w-0 text-xs text-secondary">
              {t('OAuth redirect URL')}
              <CopyableValue value={provider.redirectUri} />
            </div>
          )
        )
      }
      accounts={shown ? views : null}
      bots={bots}
      {...(provider.available &&
        (several || accounts.length === 0) && {
          add: {
            ...(connecting &&
              (!connecting.target || 'add' in connecting.target) && { label: t('Connecting…') }),
            disabled: state.busy,
            onClick: asks
              ? () => setAsking(true)
              : () => state.signIn(provider, several ? { add: true } : undefined),
          },
        })}
      adding={
        asking && (
          <NewAccountBots
            teamId={state.teamId}
            name={provider.name}
            bots={bots}
            busy={state.busy}
            onConfirm={(choice) => {
              state.signIn(provider, { add: true, bots: choice }, () => setAsking(false))
            }}
            onCancel={() => setAsking(false)}
          />
        )
      }
      empty={withStep(
        t('No account connected yet. Sign in with your own {name} account.', {
          name: provider.name,
        }),
      )}
      {...(several && {
        footnote:
          provider.id === 'treg'
            ? `${asks ? t('You choose which Bots use each account.') : t('Each account starts with no Bot allowed.')} ${t('A Bot uses a paid tool only after you approve it in the conversation.')}`
            : writes
              ? withStep(
                  asks
                    ? t('You choose which Bots use each account.')
                    : t('Each account starts with no Bot allowed.'),
                )
              : asks
                ? t(
                    'You choose which Bots use each account. Bots only read: nothing is changed in your account.',
                  )
                : t(
                    'Each account starts with no Bot allowed. Bots only read: nothing is changed in your account.',
                  ),
      })}
    >
      <ConfirmDialog
        open={leaving !== null}
        title={t('Disconnect {name}?', { name: leaving?.name ?? provider.name })}
        description={
          provider.id === 'dinzo'
            ? t(
                'Bots lose access right away. To remove access there too, disconnect Mexerica in Dinzo settings.',
              )
            : provider.id === 'tally' || provider.id === 'beehiiv'
              ? t('Bots lose access here. Revoke access in {service} too.', {
                  service: provider.name,
                })
              : t(
                  'Bots lose access to this account right away. Your other {service} accounts stay connected.',
                  { service: provider.name },
                )
        }
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(null)}
        onConfirm={() => {
          const target = leaving

          setLeaving(null)
          if (target) {
            state.disconnect(
              provider,
              target.id ? { connection: target.id, name: target.name ?? provider.name } : undefined,
            )
          }
        }}
      />
    </ConnectorAccountsPage>
  )
}
