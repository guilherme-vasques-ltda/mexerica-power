import clsx from 'clsx'

import { t } from '../../i18n'

import { cardName } from './cardName'
import { ProviderLogo } from './logos/ProviderLogo'

import type { CardId } from './connectAiDraft'

const ORDER: CardId[] = ['maritaca', 'fireworks', 'mexerica', 'kimi', 'glm', 'openrouter', 'other']

/** The cards, each with its logo, its name and whether it still needs a key. */
export function CardGrid({
  selected,
  connected,
  saved,
  legacy,
  offered,
  onPick,
}: {
  selected: CardId | null
  /** The cards connected on this computer. */
  connected: readonly CardId[]
  saved: readonly CardId[]
  legacy: readonly CardId[]
  /** IA do Mexerica shows only once the server offers it. */
  offered: boolean
  onPick: (id: CardId) => void
}) {
  const cardState = (id: CardId) => {
    if (id === 'mexerica')
      return connected.includes(id) ? t('Ready with your account') : t('Not connected')
    const count = saved.filter((card) => card === id).length

    if (count === 1) return t('1 connection')
    if (count > 1) return t('{count} connections', { count })
    if (legacy.includes(id)) return t('Not connected')

    return t('Needs a key')
  }

  return (
    <div role="radiogroup" aria-label={t('Connect your AI')} className="grid grid-cols-2 gap-2">
      {ORDER.filter((id) => id !== 'mexerica' || offered).map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={selected === id}
          onClick={() => onPick(id)}
          className={clsx(
            'flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left',
            selected === id
              ? 'border-main bg-state-selected'
              : 'border-line-control hover:bg-state-hover',
          )}
        >
          <ProviderLogo id={id} />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium text-main">{cardName(id)}</span>
            <span
              className={clsx(
                'block truncate text-[11.5px]',
                connected.includes(id) ? 'text-success' : 'text-tertiary',
              )}
            >
              {cardState(id)}
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}
