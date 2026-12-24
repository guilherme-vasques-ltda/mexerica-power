import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { BotFace } from '../connector-accounts/BotFace'
import { AccessChoice } from '../device-apps/AccessChoice'

import { botAccessChoice } from './bot-access'
import { botAccessModes } from './bot-access-labels'

import type { OwnBot } from '../connector-accounts/types'
import type { BotAccessChoice, BotAccessMode } from './bot-access'

/**
 * Asked before a new account signs in: who will use it, all the person's Bots unless they pick.
 * Nothing starts without the confirming button, and the choice is only saved once connected.
 */
export function NewAccountBots({
  name,
  bots,
  busy,
  onConfirm,
  onCancel,
}: {
  name: string
  bots: OwnBot[]
  busy: boolean
  onConfirm: (choice: BotAccessChoice) => void
  onCancel: () => void
}) {
  const [mode, setMode] = useState<BotAccessMode>('all')
  const [picked, setPicked] = useState<string[]>([])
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
      {mode === 'selected' &&
        (bots.length === 0 ? (
          <p className="text-[12.5px] text-tertiary">{t('You have no Bots in this team yet.')}</p>
        ) : (
          <ul className="max-h-72 divide-y divide-line-control/45 overflow-y-auto">
            {bots.map((bot) => (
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
        ))}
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
          disabled={busy}
          onClick={() => onConfirm(botAccessChoice(mode, picked))}
        >
          {grants ? t('Allow and connect') : t('Connect without Bots')}
        </Button>
      </div>
    </section>
  )
}
