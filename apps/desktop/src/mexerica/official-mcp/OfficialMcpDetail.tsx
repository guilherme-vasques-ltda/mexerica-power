import { CopyableValue } from '../../views/bind-account/shared'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'
import { useOwnBots } from '../connector-accounts/use-own-bots'
import { NewAccountBots } from '../composio/NewAccountBots'

import { officialMcpDescription, officialMcpStep } from './copy'
import { OfficialMcpLogo } from './logos/OfficialMcpLogo'
import { TitanosMedia } from './TitanosMedia'
import { TurnOnRequest } from './TurnOnRequest'
import { useOfficialMcpBot, useOfficialMcpNewBots, useRenameOfficialMcp } from './use-official-mcp'

import type {
  OfficialMcpConnection,
  OfficialMcpProvider,
} from '../../../shared/mexerica/official-mcp'
import type { AccountView } from '../connector-accounts/types'
import type { OfficialMcpCardsState } from './use-official-mcp-cards'
import type { OfficialMcpSignInTarget } from './window-api'

function useAccountViews(
  state: OfficialMcpCardsState,
  provider: OfficialMcpProvider,
  accounts: OfficialMcpConnection[],
  connecting: OfficialMcpSignInTarget | undefined,
  onDisconnect: (account: OfficialMcpConnection) => void,
  bots: ReturnType<typeof useOwnBots>,
): AccountView[] {
  const rename = useRenameOfficialMcp(state.teamId)
  const toggle = useOfficialMcpBot(state.teamId)
  const newBots = useOfficialMcpNewBots(state.teamId)

  return accounts.map((account) => {
    const reconnect = account.status === 'reconnect'
    const id = account.id
    const usable = provider.available && account.status === 'active'
    const keepa = provider.id === 'keepa'
    const reconnecting = connecting && 'connection' in connecting && connecting.connection === id

    return {
      key: id ?? account.createdAt,
      name: account.name ?? provider.name,
      ...(keepa && usable && { detail: t('Connected') }),
      status: reconnect
        ? {
            text: keepa ? t('Could not access this account') : t('Sign in again'),
            attention: true,
          }
        : { text: t('Connected') },
      ...(id && {
        rename: {
          defaultName: provider.name,
          onSave: (name: string) => rename.mutateAsync({ id: provider.id, connection: id, name }),
        },
      }),
      actions:
        provider.id === 'titanos' && provider.privateMedia && usable && id ? (
          account.scopes.includes('media:library:upload') ? (
            <TitanosMedia
              key={`${state.teamId}:${id}`}
              teamId={state.teamId}
              connection={id}
              name={account.name ?? provider.name}
              bots={bots.filter((bot) => account.botIds.includes(bot.sessionId))}
            />
          ) : (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={state.busy}
              onClick={() => state.signIn(provider, { connection: id, privateMedia: true })}
            >
              {t('Enable uploads')}
            </Button>
          )
        ) : (
          reconnect &&
          provider.available && (
            <Button
              type="button"
              size="sm"
              disabled={state.busy}
              onClick={() => state.signIn(provider, id ? { connection: id } : undefined)}
            >
              {reconnecting ? t('Connecting…') : t('Sign in again')}
            </Button>
          )
        ),
      disconnect: { disabled: state.busy, onClick: () => onDisconnect(account) },
      ...(id && account.name !== undefined
        ? {
            access: (bot) => {
              const allowed = account.botIds.includes(bot.sessionId)

              return {
                allowed,
                disabled: !usable && !allowed,
                waiting: allowed && !usable,
                onToggle: (on) =>
                  toggle.mutate({
                    id: provider.id,
                    connection: id,
                    botId: bot.sessionId,
                    allowed: on,
                  }),
              }
            },
            ...(account.newBots !== undefined && {
              newBots: {
                on: account.newBots,
                disabled: !usable && !account.newBots,
                saving: newBots.isPending,
                onChange: (allowed) => newBots.mutate({ id: provider.id, connection: id, allowed }),
              },
            }),
          }
        : { note: t('It works in your own conversations. Bots cannot use it yet.') }),
    } satisfies AccountView
  })
}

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
