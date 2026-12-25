import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { AccountBots } from '../connector-accounts/ConnectorAccountsPage'
import { AccessChoice } from '../device-apps/AccessChoice'

import { allBots, pickedBots } from '../../../shared/mexerica/bot-access'
import { botAccessModes } from './bot-access-labels'
import { AllBotsList } from './BotSwitches'
import { useBotAccess, useBotsToConfirm } from './use-bot-access'

import type { AccountView, OwnBot } from '../connector-accounts/types'
import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'

/**
 * Which Bots use a connected account, folded under it: all of them or the ones turned on. The Bots
 * are the same saved permissions as in each Bot's details; with all chosen, only those it does not
 * reach are listed: the ones with a choice of their own, and the ones the person did not make.
 */
export function ConnectionBots({
  teamId,
  id,
  account,
  bots,
}: {
  teamId: string
  id: string
  account: Pick<AccountView, 'name' | 'access'>
  bots: OwnBot[]
}) {
  const { query, save } = useBotAccess(teamId, id)
  const [confirming, setConfirming] = useState(false)
  const view = query.data
  const each = bots.map((bot) => ({ bot, access: account.access?.(bot) ?? null }))
  const known = each.every(({ access }) => access !== null)
  const allowed = each.filter(({ access }) => access?.allowed === true).map(({ bot }) => bot)
  const own = each
    .filter(({ access }) => access && !(access.allowed && access.level?.value === 'all'))
    .map(({ bot }) => bot)
  const write = (choice: BotAccessChoice) => {
    if (view) save.mutate({ choice, revision: view.revision })
  }
  const summary =
    view?.mode === 'all'
      ? own.length > 0
        ? t('All Bots, with exceptions')
        : t('All Bots')
      : view && known
        ? allowed.length > 0
          ? t('Bots allowed: {count}', { count: allowed.length })
          : t('No Bot allowed')
        : ''

  return (
    <Collapsible.Root>
      <Collapsible.Trigger className="group flex w-full items-center gap-1.5 rounded-md text-left text-[12.5px] font-medium text-main outline-none focus-visible:ring-2 focus-visible:ring-line-focus">
        <ChevronRight
          aria-hidden
          className="h-3.5 w-3.5 shrink-0 text-tertiary transition-transform group-data-[panel-open]:rotate-90 rtl:-scale-x-100"
        />
        <span className="min-w-0 flex-1">{t('Which Bots can use it')}</span>
        <span className="text-[12px] font-normal text-secondary">{summary}</span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="space-y-3 pt-3">
        {query.isError && !view ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-[12.5px] text-main">
            {t('Could not load which Bots use this account.')}
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => void query.refetch()}
            >
              {t('Try again')}
            </Button>
          </div>
        ) : !view ? (
          <p role="status" className="text-[12.5px] text-tertiary">
            {t('Loading...')}
          </p>
        ) : (
          <>
            <AccessChoice
              value={view.mode}
              choices={botAccessModes()}
              disabled={save.isPending || !known}
              ariaLabel={t('Which Bots can use it')}
              onChange={(mode) => {
                setConfirming(mode === 'all')
                if (mode === 'selected' && view.mode === 'all')
                  write(pickedBots(allowed.map(({ sessionId }) => sessionId)))
              }}
            />
            {confirming && (
              <ConfirmAll
                teamId={teamId}
                id={id}
                name={account.name}
                onConfirm={(choice) => {
                  setConfirming(false)
                  write(choice)
                }}
                onCancel={() => setConfirming(false)}
              />
            )}
            {view.mode === 'all' && (
              <p className="text-[12.5px] text-secondary">
                {t(
                  'All your Bots in this team, including the ones you create later, can do everything this account allows.',
                )}
              </p>
            )}
            {view.mode === 'all' && own.length > 0 && (
              <p className="text-[12.5px] text-secondary">
                {t('These Bots do not follow this choice. Change each one here:')}
              </p>
            )}
            {(view.mode === 'selected' || own.length > 0) && (
              <AccountBots account={account} bots={view.mode === 'all' ? own : bots} />
            )}
          </>
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

/** Asked in place before all: the Bots it turns on in this account, by name. */
function ConfirmAll({
  teamId,
  id,
  name,
  onConfirm,
  onCancel,
}: {
  teamId: string
  id: string
  name: string
  onConfirm: (choice: BotAccessChoice) => void
  onCancel: () => void
}) {
  const list = useBotsToConfirm(teamId, id)
  const [off, setOff] = useState<string[]>([])
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => heading.current?.focus(), [])

  return (
    <section
      aria-label={t('Allow all your Bots to use {name}?', { name })}
      className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3"
    >
      <h4 ref={heading} tabIndex={-1} className="text-[13px] font-medium text-main outline-none">
        {t('Allow all your Bots to use {name}?', { name })}
      </h4>
      <p className="text-[12.5px] text-main">
        {t(
          'All your Bots in this team, including the ones you create later, can do everything this account allows. Bots you turned off or limited stay as they are.',
        )}
      </p>
      <AllBotsList name={name} list={list} busy={false} off={off} setOff={setOff} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={!list.data}
          onClick={() => list.data && onConfirm(allBots(list.data, off))}
        >
          {t('Allow all Bots')}
        </Button>
      </div>
    </section>
  )
}
