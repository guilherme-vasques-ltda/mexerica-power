// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { OfficialAccountAccess } from './OfficialAccountAccess'
import { TitanosMedia } from './TitanosMedia'
import { useOfficialMcpBot, useOfficialMcpNewBots, useRenameOfficialMcp } from './use-official-mcp'

import type {
  OfficialMcpConnection,
  OfficialMcpProvider,
} from '../../../shared/mexerica/official-mcp'
import type { AccountView, OwnBot } from '../connector-accounts/types'
import type { OfficialMcpCardsState } from './use-official-mcp-cards'
import type { OfficialMcpSignInTarget } from './window-api'

export function useAccountViews(
  state: OfficialMcpCardsState,
  provider: OfficialMcpProvider,
  accounts: OfficialMcpConnection[],
  connecting: OfficialMcpSignInTarget | undefined,
  onDisconnect: (account: OfficialMcpConnection) => void,
  bots: OwnBot[],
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

    const view = {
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

    if (id && view.access && provider.botAccessReview)
      return {
        ...view,
        bots: (
          <OfficialAccountAccess
            teamId={state.teamId}
            account={{ ...account, id }}
            usable={usable}
            bots={bots}
            name={view.name}
            newBots={view.newBots}
          />
        ),
      }

    return view
  })
}
