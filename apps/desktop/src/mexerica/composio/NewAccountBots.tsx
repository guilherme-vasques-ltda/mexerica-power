import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { AccessChoice } from '../device-apps/AccessChoice'

import { allBots, pickedBots } from '../../../shared/mexerica/bot-access'
import { botAccessModes } from './bot-access-labels'
import { AllBotsList, BotSwitches } from './BotSwitches'
import { useBotsToConfirm } from './use-bot-access'

import type { OwnBot } from '../connector-accounts/types'
import type { BotAccessChoice, BotAccessMode } from '../../../shared/mexerica/bot-access'

/**
 * Asked before a new account signs in: who will use it, all the person's Bots unless they pick.
 * Nothing starts without the confirming button, and the choice is only saved once connected. The
 * page closes it when the sign-in starts: one refused leaves it here, with the Bots turned off.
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
  const [off, setOff] = useState<string[]>([])
  const list = useBotsToConfirm(teamId)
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
      {mode === 'all' ? (
        <AllBotsList name={name} list={list} busy={busy} off={off} setOff={setOff} />
      ) : bots.length === 0 ? (
        <p className="text-[12.5px] text-tertiary">{t('You have no Bots in this team yet.')}</p>
      ) : (
        <BotSwitches
          name={name}
          bots={bots}
          busy={busy}
          isOn={(id) => picked.includes(id)}
          onChange={(id, on) =>
            setPicked((now) => (on ? [...now, id] : now.filter((each) => each !== id)))
          }
        />
      )}
      <p className="text-[12px] text-tertiary">
        {t(
          'The team and other people’s Bots get no access. Actions that ask for your ok keep asking. You can change this later.',
        )}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          focusableWhenDisabled
          onClick={onCancel}
        >
          {t('Cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={busy || (mode === 'all' && !list.data)}
          focusableWhenDisabled
          onClick={() => {
            if (mode === 'selected') onConfirm(pickedBots(picked))
            else if (list.data) onConfirm(allBots(list.data, off))
          }}
        >
          {grants ? t('Allow and connect') : t('Connect without Bots')}
        </Button>
      </div>
    </section>
  )
}
