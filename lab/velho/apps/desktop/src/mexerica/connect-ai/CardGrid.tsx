import { useState } from 'react'

import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'
import { programName } from '../ai-for-bots/model'

import { PLAN_CARDS } from './cardGroups'
import { cardName } from './cardName'
import { CONNECT_AI_PROVIDERS } from './catalog'
import { ProviderLogo } from './logos/ProviderLogo'
import { PENDING_PI_PROVIDERS } from './piCatalog'
import { PLAN_PROGRAMS } from './planPrograms'
import { PlanRuntimeCards } from './PlanRuntimeCards'

import type { PlanOpening } from './PlanRuntimeCards'
import type { CardId } from './connectAiDraft'
import type { ReactNode } from 'react'

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="text-sm font-medium text-main">
        {title}
        {hint && <span className="ml-2 text-xs font-normal text-tertiary">{hint}</span>}
      </h3>
      {children}
    </section>
  )
}

/** The Add connection page: every place an AI can come from, grouped, with a search. */
export function CardGrid({
  saved,
  legacy,
  offered,
  off = [],
  keys: keysOn = true,
  teamId,
  showPlans = true,
  onPick,
  onPlan,
}: {
  saved: readonly CardId[]
  legacy: readonly CardId[]
  /** IA do Mexerica shows only once the server offers it. */
  offered: boolean
  /** Cards the server took out; one with saved connections stays so they can be removed. */
  off?: readonly CardId[]
  /** Whether this computer can connect an AI with a key. */
  keys?: boolean
  teamId?: string
  showPlans?: boolean
  onPick: (id: CardId) => void
  onPlan?: (opening: PlanOpening) => void
}) {
  const [query, setQuery] = useState('')
  const matches = (label: string) => fold(label).includes(fold(query))
  const listed = keysOn
    ? CONNECT_AI_PROVIDERS.filter(
        (item) =>
          (!off.includes(item.id) || saved.includes(item.id)) &&
          matches(`${item.name} ${item.aliases ?? ''}`),
      ).map((item) => item.id)
    : []
  const plans = listed.filter((id) => PLAN_CARDS.has(id))
  const keys: CardId[] = [
    ...listed.filter((id) => !PLAN_CARDS.has(id)),
    ...(keysOn && offered && matches(cardName('mexerica')) ? ['mexerica' as const] : []),
  ]
  const other = keysOn && matches(cardName('other'))
  const pending = keysOn ? PENDING_PI_PROVIDERS.filter(([, name]) => matches(name)) : []
  const programs = PLAN_PROGRAMS.filter(
    (provider) => showPlans && (matches(t('Subscriptions')) || matches(programName(provider))),
  )
  const cardState = (id: CardId) => {
    const count = saved.filter((card) => card === id).length

    if (count === 1) return t('1 connection')
    if (count > 1) return t('{count} connections', { count })
    if (legacy.includes(id)) return t('Key already saved')

    return undefined
  }

  const card = (id: CardId) => {
    const state = cardState(id)

    return (
      <button
        key={id}
        type="button"
        onClick={() => onPick(id)}
        className="flex items-center gap-2.5 rounded-lg border border-line-control px-3 py-2.5 text-left hover:bg-state-hover"
      >
        <ProviderLogo id={id} name={cardName(id)} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-main">{cardName(id)}</span>
          {state && <span className="block truncate text-[11.5px] text-tertiary">{state}</span>}
        </span>
      </button>
    )
  }
  const grid = (ids: CardId[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
      {ids.map(card)}
    </div>
  )

  return (
    <div className="space-y-5">
      <input
        type="search"
        aria-label={t('Search AI providers')}
        placeholder={t('Search AI providers')}
        className={inputClasses}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {programs.length > 0 && (
        <Group title={t('Subscriptions')} hint={t('Use the plan you already pay for.')}>
          <PlanRuntimeCards teamId={teamId} programs={programs} onOpen={onPlan} />
        </Group>
      )}
      {plans.length > 0 && <Group title={t('Coding plans')}>{grid(plans)}</Group>}
      {(keys.length > 0 || pending.length > 0) && (
        <Group title={t('Access keys')}>
          {keys.length > 0 && grid(keys)}
          {pending.length > 0 && (
            <details open={query.trim() ? true : undefined} className="text-xs text-secondary">
              <summary className="cursor-pointer py-1">
                {t('Other providers in the Mexerica catalogue')}
              </summary>
              <p className="my-2">
                {t('This version cannot verify a connection for these providers.')}
              </p>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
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
        </Group>
      )}
      {other && <Group title={t('Your own address')}>{grid(['other'])}</Group>}
      {!keys.length && !plans.length && !pending.length && !other && programs.length === 0 && (
        <p role="status" className="text-xs text-secondary">
          {t('No matching AI providers')}
        </p>
      )}
    </div>
  )
}
