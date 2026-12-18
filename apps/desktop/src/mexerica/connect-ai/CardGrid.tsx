import clsx from 'clsx'
import { useState } from 'react'

import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'
import { programName } from '../ai-for-bots/model'

import { cardName } from './cardName'
import { CONNECT_AI_PROVIDERS } from './catalog'
import { ProviderLogo } from './logos/ProviderLogo'
import { PENDING_PI_PROVIDERS } from './piCatalog'
import { PLAN_PROGRAMS } from './planPrograms'
import { PlanRuntimeCards } from './PlanRuntimeCards'

import type { CardId } from './connectAiDraft'

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

/** The cards, each with its logo, its name and whether it still needs a key. */
export function CardGrid({
  selected,
  connected,
  saved,
  legacy,
  offered,
  off = [],
  teamId,
  showPlans = true,
  onPick,
}: {
  selected: CardId | null
  /** The cards connected on this computer. */
  connected: readonly CardId[]
  saved: readonly CardId[]
  legacy: readonly CardId[]
  /** IA do Mexerica shows only once the server offers it. */
  offered: boolean
  /** Cards the server took out; one with saved connections stays so they can be removed. */
  off?: readonly CardId[]
  teamId?: string
  showPlans?: boolean
  onPick: (id: CardId) => void
}) {
  const [query, setQuery] = useState('')
  const matches = (label: string) => fold(label).includes(fold(query))
  const keys: CardId[] = [
    ...CONNECT_AI_PROVIDERS.filter(
      (item) =>
        (!off.includes(item.id) || saved.includes(item.id)) &&
        matches(`${item.name} ${item.aliases ?? ''}`),
    ).map((item) => item.id),
    ...(matches(cardName('other')) ? ['other' as const] : []),
  ]
  const gateway = CONNECT_AI_PROVIDERS.find((item) => item.id === selected && item.gateway)
  const pending = PENDING_PI_PROVIDERS.filter(([, name]) => matches(name))
  const mexerica = matches(cardName('mexerica'))
  const programs = PLAN_PROGRAMS.filter(
    (provider) =>
      showPlans &&
      (matches(t('Sign in with an account (subscription plans)')) ||
        matches(programName(provider))),
  )
  const cardState = (id: CardId) => {
    if (id === 'mexerica')
      return connected.includes(id) ? t('Ready with your account') : t('Not connected')
    const count = saved.filter((card) => card === id).length

    if (count === 1) return t('1 connection')
    if (count > 1) return t('{count} connections', { count })
    if (legacy.includes(id)) return t('Not connected')

    return t('Needs a key')
  }

  const radio = (id: CardId) => (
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
      <ProviderLogo id={id} name={cardName(id)} />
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
  )

  return (
    <div className="space-y-4">
      <input
        type="search"
        aria-label={t('Search AI providers')}
        placeholder={t('Search AI providers')}
        className={inputClasses}
        value={query}
        onChange={(event) => {
          const next = event.target.value
          const current = CONNECT_AI_PROVIDERS.find((item) => item.id === selected)

          setQuery(next)
          if (
            selected &&
            !fold(`${cardName(selected)} ${current?.aliases ?? ''}`).includes(fold(next))
          )
            onPick(selected)
        }}
      />
      {(keys.length > 0 || pending.length > 0) && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium text-main">{t('Connect with an API key')}</h3>
          {keys.length > 0 && (
            <div
              role="radiogroup"
              aria-label={t('Connect with an API key')}
              className="grid max-h-80 grid-cols-2 gap-2 overflow-auto overscroll-contain p-0.5 scrollbar-thin"
            >
              {keys.map(radio)}
            </div>
          )}
          {gateway && (
            <p className="text-xs leading-5 text-secondary">
              {t('The conversation content goes to {name} using your key.', {
                name: gateway.name,
              })}
            </p>
          )}
          {pending.length > 0 && (
            <details open={query.trim() ? true : undefined} className="text-xs text-secondary">
              <summary className="cursor-pointer py-1">
                {t('Other providers in the Mexerica catalogue')}
              </summary>
              <p className="my-2">
                {t('This version cannot verify a connection for these providers.')}
              </p>
              <ul className="grid grid-cols-2 gap-2">
                {pending.map(([id, name]) => (
                  <li
                    key={id}
                    className="flex items-center gap-2 rounded-lg border border-line-control px-2 py-1.5"
                  >
                    <ProviderLogo id={id} name={name} />
                    {name}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
      {mexerica && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium text-main">{t('Connect with Mexerica')}</h3>
          {offered ? (
            <div
              role="radiogroup"
              aria-label={t('Connect with Mexerica')}
              className="grid grid-cols-2 gap-2"
            >
              {radio('mexerica')}
            </div>
          ) : (
            <p className="text-xs text-secondary">
              {t('Mexerica AI is not offered for this account.')}
            </p>
          )}
        </section>
      )}
      {programs.length > 0 && <PlanRuntimeCards teamId={teamId} programs={programs} />}
      {!keys.length && !pending.length && !mexerica && programs.length === 0 && (
        <p role="status" className="text-xs text-secondary">
          {t('No matching AI providers')}
        </p>
      )}
    </div>
  )
}
