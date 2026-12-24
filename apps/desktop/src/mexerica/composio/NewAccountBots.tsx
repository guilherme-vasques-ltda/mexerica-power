import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { BotFace } from '../connector-accounts/BotFace'
import { AccessChoice } from '../device-apps/AccessChoice'

import { botAccessChoice } from './bot-access'
import { botAccessModes } from './bot-access-labels'
import { useBotsToConfirm } from './use-bot-access'

import type { OwnBot } from '../connector-accounts/types'
import type { BotAccessChoice, BotAccessMode } from './bot-access'

/**
 * Asked before a new account signs in: who will use it, all the person's Bots unless they pick.
 * Nothing starts without the confirming button, and the choice is only saved once connected.
 */
export function NewAccountBots({
  teamId,
  name,
  bots,
  busy,
  onConfirm,
  onCancel,
}: {
  teamId: string
  name: string
  bots: OwnBot[]
  busy: boolean
  onConfirm: (choice: BotAccessChoice) => void
  onCancel: () => void
}) {
  const [mode, setMode] = useState<BotAccessMode>('all')
  const [picked, setPicked] = useState<string[]>([])
  const toConfirm = useBotsToConfirm(teamId)
  const unconfirmed = bots.filter(({ sessionId }) => toConfirm.data?.includes(sessionId))
  const listed = mode === 'all' ? unconfirmed : bots
  const heading = useRef<HTMLHeadingElement>(null)
  const grants = mode === 'all' || picked.length > 0

  useEffect(() => heading.current?.focus(), [])

  return (
    <section
      aria-label={t('Which Bots can use it')}
      className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 ref={heading} tabIndex={-1} className="text-[13px] font-medium text-main outline-none">
          {t('Which Bots can use it')}
        </h4>
        <AccessChoice
          value={mode}
          choices={botAccessModes()}
          disabled={busy}
          ariaLabel={t('Which Bots can use it')}
          onChange={setMode}
        />
      </div>
      <p className="text-[12.5px] text-main">
        {mode === 'all'
          ? t(
              'All your Bots in this team, including the ones you create later, can do everything this account allows.',
            )
          : t('Only the Bots you turn on can do everything this account allows.')}
      </p>
      {mode === 'all' && (
        <p className="text-[12.5px] text-secondary">
          {t(
            'A Bot made by another Bot or by an automation never gets more access than whoever made it.',
          )}
        </p>
      )}
      {mode === 'all' && toConfirm.isError && (
        <p role="alert" className="text-[12.5px] text-main">
          {t(
            'Could not check which Bots need your confirmation. They stay off until you turn them on.',
          )}
        </p>
      )}
      {mode === 'all' && unconfirmed.length > 0 && (
        <p className="text-[12.5px] text-main">
          {t(
            'We could not confirm that you made these Bots. They stay off unless you turn them on:',
          )}
        </p>
      )}
      {mode === 'selected' && bots.length === 0 && (
        <p className="text-[12.5px] text-tertiary">{t('You have no Bots in this team yet.')}</p>
      )}
      {listed.length > 0 && (
        <ul className="max-h-72 divide-y divide-line-control/45 overflow-y-auto">
          {listed.map((bot) => (
            <li key={bot.sessionId} className="flex items-center gap-2.5 py-1.5">
              <BotFace bot={bot} />
              <span className="min-w-0 flex-1 truncate text-[13px] text-main">{bot.title}</span>
              <Switch
                checked={picked.includes(bot.sessionId)}
                disabled={busy}
                label={t('Allow {bot} to use {name}', { bot: bot.title, name })}
                onChange={(on) =>
                  setPicked((now) =>
                    on ? [...now, bot.sessionId] : now.filter((id) => id !== bot.sessionId),
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
      <p className="text-[12px] text-tertiary">
        {t(
          'The team and other people’s Bots get no access. Actions that ask for your ok keep asking. You can change this later.',
        )}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={busy || (mode === 'all' && toConfirm.isPending)}
          onClick={() =>
            onConfirm(
              botAccessChoice(
                mode,
                picked,
                unconfirmed.map(({ sessionId }) => sessionId).filter((id) => picked.includes(id)),
              ),
            )
          }
        >
          {grants ? t('Allow and connect') : t('Connect without Bots')}
        </Button>
      </div>
    </section>
  )
}
