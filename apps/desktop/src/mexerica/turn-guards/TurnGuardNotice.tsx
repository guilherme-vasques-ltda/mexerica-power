import { useSyncExternalStore } from 'react'

import { t } from '../../i18n'

import { subscribeTurnGuards, turnGuardState } from './turnGuards'

/** A discreet line above the composer, by Stop, while a turn needs a look. */
export function TurnGuardNotice({ streamId }: { streamId: string | null | undefined }) {
  const state = useSyncExternalStore(subscribeTurnGuards, () => turnGuardState(streamId))

  if (!state?.repeat) return null

  return (
    <div role="status" className="flex flex-col items-end gap-0.5 px-3 pb-1 text-xs text-secondary">
      <span>
        {t('The bot repeated this action {count}×', { count: String(state.repeat.count) })}
      </span>
    </div>
  )
}
