// Whether a Task starts on each new sub-issue, and which Agent does it.
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { Picker } from '../Picker'

export function SplitStart({
  on,
  onChange,
  bots,
  botId,
  onBot,
  loading,
  failed,
  onRetry,
  disabled,
}: {
  on: boolean
  onChange: (on: boolean) => void
  bots: { id: string; name: string }[]
  botId: string | undefined
  onBot: (botId: string) => void
  loading: boolean
  /** Your Agents could not be read, which is not the same as having none. */
  failed: boolean
  onRetry: () => void
  disabled: boolean
}) {
  const [anchor, setAnchor] = useState<Element>()
  const none = !loading && !failed && !bots.length

  return (
    <div className="mt-2 border-t border-line-control/60 pt-2">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] text-main">{t('Start a Task on each one')}</span>
          <small className="block text-[12.5px] text-secondary">
            {none
              ? t('None of your Agents may work with this Linear account.')
              : t('Off, only the sub-issues are created.')}
          </small>
        </span>
        <Switch
          label={t('Start a Task on each one')}
          checked={on}
          disabled={disabled || !bots.length}
          onChange={onChange}
        />
      </div>
      {failed && !bots.length && (
        <p role="alert" className="text-[12.5px] text-status-danger">
          {t('Could not load your Agents.')}{' '}
          <Button variant="ghost" size="xs" onClick={onRetry}>
            {t('Try again')}
          </Button>
        </p>
      )}
      {on && bots.length > 1 && (
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-haspopup="listbox"
          onClick={(event) => setAnchor(event.currentTarget)}
        >
          {`${t('Agent')}: ${bots.find((bot) => bot.id === botId)?.name ?? ''}`}
        </Button>
      )}
      {anchor && (
        <Picker
          anchor={anchor}
          label={t('Agent')}
          choices={bots.map((bot) => ({ value: bot.id, label: bot.name }))}
          onClose={() => setAnchor(undefined)}
          onPick={(value) => {
            setAnchor(undefined)
            onBot(value)
          }}
        />
      )}
    </div>
  )
}
