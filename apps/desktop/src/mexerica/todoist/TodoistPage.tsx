import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { useEffectsAccess } from '../connector-accounts/use-effects-access'
import { useOwnBots } from '../connector-accounts/use-own-bots'
import { NewAccountBots } from '../composio/NewAccountBots'

import { todoistDescription, todoistErrorText } from './copy'
import { TodoistLogo } from './TodoistLogo'
import { TodoistProjects } from './TodoistProjects'
import { TodoistSync } from './TodoistSync'
import {
  useDisconnectTodoist,
  useStartTodoist,
  useTodoist,
  useTodoistBot,
  useTodoistNewBots,
} from './use-todoist'

import type { TodoistAccount, TodoistState } from '../../../shared/mexerica/todoist'
import type { AccountView } from '../connector-accounts/types'
import type { EffectHints } from '../ConnectionPolicyConfirm'

/** What each action does in Todoist; deleting asks again in the conversation. */
const todoistHints = (): EffectHints => ({
  read: t('Sees the tasks and sections of the chosen projects, completed ones too.'),
  create: t('Creates tasks and subtasks.'),
  edit: t('Changes, moves, completes and reopens tasks. Completing one completes its subtasks.'),
  delete: t('Deletes tasks for good. The Bot always asks you in the conversation first.'),
})

/**
 * Todoist's page in Connectors: the person's account for their Bots, with its projects and what each
 * Bot may do, and below it, apart, the sync with My tasks.
 */
export function TodoistPage({
  teamId,
  state,
  onOpenPlugin,
}: {
  teamId: string
  state: TodoistState
  /** Opens the same service connected through Mexerica Plugins, when the person has it. */
  onOpenPlugin?: () => void
}) {
  const bots = useOwnBots(teamId)
  const start = useStartTodoist(teamId)
  const disconnect = useDisconnectTodoist(teamId)
  const setBot = useTodoistBot(teamId)
  const access = useEffectsAccess({
    service: 'todoist',
    hints: todoistHints(),
    busy: setBot.isPending,
    write: (_id, botId, effects) => setBot.mutate({ botId, effects }),
  })
  const newBots = useTodoistNewBots(teamId)
  const [leaving, setLeaving] = useState(false)
  const [asking, setAsking] = useState(false)
  const { available } = state
  const view = (account: TodoistAccount): AccountView => {
    const reconnect = account.status === 'reconnect'

    return {
      key: 'bots',
      name: 'Todoist',
      detail: [account.name, account.email].filter(Boolean).join(' · '),
      status: reconnect
        ? { text: todoistErrorText('reconnect'), attention: true }
        : { text: t('Connected') },
      actions: (reconnect || account.readOnly) && (
        <Button
          type="button"
          size="sm"
          variant={reconnect ? 'primary' : 'secondary'}
          disabled={start.isPending}
          onClick={() => start.mutate({ purpose: 'bots' })}
        >
          {t('Sign in again')}
        </Button>
      ),
      disconnect: { disabled: disconnect.isPending, onClick: () => setLeaving(true) },
      access: access.accessFor({
        id: 'bots',
        name: 'Todoist',
        email: account.email,
        usable: !reconnect,
        bots: account.bots,
      }),
      ...(account.newBots !== undefined && {
        newBots: {
          on: account.newBots,
          disabled: reconnect && !account.newBots,
          saving: newBots.isPending,
          onChange: (allowed) => newBots.mutate(allowed),
        },
      }),
      extra: (
        <div className="space-y-3">
          {account.readOnly && (
            <p role="status" className="plugin-notice">
              {t(
                'You chose read-only access in Todoist, so Bots cannot change tasks. Sign in again and choose full access.',
              )}
            </p>
          )}
          <TodoistProjects
            teamId={teamId}
            account={account}
            readers={state.openTasks ? bots.filter((bot) => !bot.berga && !bot.archivedAt) : []}
          />
        </div>
      ),
    }
  }

  return (
    <ConnectorAccountsPage
      logo={<TodoistLogo size={40} />}
      smallLogo={<TodoistLogo size={28} />}
      name="Todoist"
      description={todoistDescription()}
      notice={
        !available && (
          <div className="plugin-notice" role="status">
            <p className="font-medium text-main">{t('Not turned on yet')}</p>
            <p>{t('An administrator needs to turn on Todoist on this server.')}</p>
          </div>
        )
      }
      accounts={available ? (state.bots ? [view(state.bots)] : []) : null}
      bots={bots}
      {...(!state.bots && {
        add: {
          disabled: start.isPending,
          secondary: state.sync.account !== null,
          onClick: state.botAccess
            ? () => setAsking(true)
            : () => start.mutate({ purpose: 'bots' }),
        },
      })}
      adding={
        asking &&
        !state.bots && (
          <NewAccountBots
            teamId={teamId}
            name="Todoist"
            bots={bots}
            busy={start.isPending}
            onConfirm={(choice) => {
              start.mutate({ purpose: 'bots', bots: choice }, { onSuccess: () => setAsking(false) })
            }}
            onCancel={() => setAsking(false)}
          />
        )
      }
      empty={t('No account connected yet.')}
      footnote={
        state.botAccess
          ? t('You choose which Bots use it. They only reach the projects you choose below.')
          : t('It starts with no Bot allowed and no project chosen.')
      }
    >
      {available && <TodoistSync teamId={teamId} state={state} />}
      {onOpenPlugin && (
        <section className="flex flex-wrap items-center justify-between gap-2 border-t border-line-control/55 pt-3">
          <p className="min-w-0 flex-1 text-[12.5px] text-secondary">
            {t('You also have Todoist connected through Mexerica Plugins.')}
          </p>
          <Button type="button" size="sm" variant="secondary" onClick={onOpenPlugin}>
            {t('Manage')}
          </Button>
        </section>
      )}
      {access.confirm}
      <ConfirmDialog
        open={leaving}
        title={t('Disconnect {name}?', { name: 'Todoist' })}
        description={t(
          'Your Bots lose access to Todoist right away. No task is deleted, and the sync does not change.',
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false)
          disconnect.mutate('bots')
        }}
      />
    </ConnectorAccountsPage>
  )
}

/** Todoist's page as Connectors opens it, read again while a sync is on. */
export function TodoistScreen({
  teamId,
  onOpenPlugin,
}: {
  teamId: string
  onOpenPlugin?: () => void
}) {
  const state = useTodoist(teamId, true).data

  return state ? (
    <TodoistPage teamId={teamId} state={state} onOpenPlugin={onOpenPlugin} />
  ) : (
    <p role="status" className="px-6 text-sm text-secondary">
      {t('Loading…')}
    </p>
  )
}
