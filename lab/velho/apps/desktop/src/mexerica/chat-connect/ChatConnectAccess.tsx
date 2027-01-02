import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { CONNECTION_EFFECTS } from '../connection-policy-contract'
import { effectLabel } from '../connection-policy-labels'
import { PocketActions } from '../pocket/Pocket'
import { PocketLine } from '../pocket/PocketLine'

import { MAX_CARD_BOTS } from './contract'

import type { ConnectionEffect } from '../connection-policy-contract'

/** The card's last step, whatever it connected: the Bots that use it and what they may do. */
export function ChatConnectAccess({
  bots,
  thisBot,
  botIds,
  onBots,
  effects,
  onEffects,
  allActions,
  busy,
  onBack,
  onDone,
}: {
  bots: { id: string; title: string }[]
  thisBot: string | null
  botIds: string[]
  onBots: (ids: string[]) => void
  effects: ConnectionEffect[]
  onEffects: (effects: ConnectionEffect[]) => void
  /** For a connection whose actions are not classified: the explicit consent to all of them. */
  allActions?: { checked: boolean; onChange: (on: boolean) => void }
  busy: boolean
  onBack: () => void
  onDone: () => void
}) {
  return (
    <>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="pb-1 text-[13px] text-main">{t('Which Bots use it?')}</legend>
        {bots.length > MAX_CARD_BOTS && (
          <p className="text-[12.5px] text-secondary">
            {t('You can choose up to {count} Bots.', { count: MAX_CARD_BOTS })}
          </p>
        )}
        {bots.length === 0 && (
          <p className="text-[12.5px] text-secondary">{t('You have no Bots to enable.')}</p>
        )}
        {bots.map((bot) => (
          <label key={bot.id} className="flex items-center gap-2 text-[13px] text-main">
            <Checkbox
              checked={botIds.includes(bot.id)}
              disabled={!botIds.includes(bot.id) && botIds.length >= MAX_CARD_BOTS}
              onCheckedChange={(on) =>
                onBots(on ? [...botIds, bot.id] : botIds.filter((id) => id !== bot.id))
              }
            />
            {bot.id === thisBot ? t('{name} (this chat)', { name: bot.title }) : bot.title}
          </label>
        ))}
      </fieldset>
      {botIds.length > 0 && allActions && (
        <label className="flex items-center gap-2 text-[13px] text-main">
          <Checkbox checked={allActions.checked} onCheckedChange={allActions.onChange} />
          {t('All actions of this server, including new ones')}
        </label>
      )}
      {botIds.length > 0 && !allActions && (
        <fieldset className="flex flex-wrap gap-3">
          <legend className="pb-1 text-[13px] text-main">{t('What they may do')}</legend>
          {CONNECTION_EFFECTS.map((effect) => (
            <label key={effect} className="flex items-center gap-1.5 text-[13px] text-main">
              <Checkbox
                checked={effects.includes(effect)}
                onCheckedChange={(on) =>
                  onEffects(on ? [...effects, effect] : effects.filter((e) => e !== effect))
                }
              />
              {effectLabel(effect)}
            </label>
          ))}
        </fieldset>
      )}
      <PocketActions>
        <Button
          size="sm"
          disabled={
            busy || (botIds.length > 0 && (allActions ? !allActions.checked : effects.length === 0))
          }
          onClick={onDone}
        >
          {t('Done')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onBack}>
          {t('Back')}
        </Button>
      </PocketActions>
    </>
  )
}

/** The card's closing line, from what the server confirmed. */
export function ConnectedLine({
  name,
  done,
}: {
  name: string
  done: { bots: number; forThisBot: boolean }
}) {
  return (
    <PocketLine end="done">
      {name} ·{' '}
      {done.forThisBot
        ? done.bots === 1
          ? t('Connected. Enabled for this Bot.')
          : t('Connected. Enabled for {count} Bots, this one included.', { count: done.bots })
        : t('Connected. This Bot is not enabled to use it.')}
    </PocketLine>
  )
}
