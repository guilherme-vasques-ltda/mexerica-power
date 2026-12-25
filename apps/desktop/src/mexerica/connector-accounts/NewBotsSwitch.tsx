import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import type { NewBots } from './types'

/** Whether the Bots the person makes later get this account; turning it on asks first. */
export function NewBotsSwitch({ name, newBots }: { name: string; newBots: NewBots }) {
  const [asking, setAsking] = useState(false)
  const label = t('Let new Bots use this account')

  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 space-y-0.5">
        <p className="text-[12.5px] text-main">{label}</p>
        <p className="text-[12px] text-tertiary">
          {newBots.on
            ? t('A Bot you create later can already do everything this account allows.')
            : t('A Bot created later starts without access to this account.')}
        </p>
      </div>
      <Switch
        checked={newBots.on}
        disabled={newBots.disabled ?? false}
        saving={newBots.saving ?? false}
        label={label}
        onChange={(on) => (on ? setAsking(true) : newBots.onChange(false))}
      />
      <ConfirmDialog
        open={asking}
        title={t('Let new Bots use {name}?', { name })}
        description={t(
          'Each Bot you create later in this team will be able to do everything this account allows. The Bots you already have do not change.',
        )}
        confirmLabel={t('Allow')}
        onConfirm={() => {
          setAsking(false)
          newBots.onChange(true)
        }}
        onClose={() => setAsking(false)}
      />
    </div>
  )
}
