// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Combobox } from '@base-ui/react/combobox'
import clsx from 'clsx'
import { Search } from 'lucide-react'
import { useState } from 'react'

import { readLocalStorage } from '../../app/localStorage'
import { openInApp } from '../../app/workspace/openInApp'
import { customProviderHost } from '../../components/agent/panel/customProviderHost'
import { splitProvider } from '../../components/agent/panel/modelSelectorParts'
import {
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../../components/ui/combobox'
import { Kbd } from '../../components/ui/kbd'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { t } from '../../i18n'
import { modelChoiceLabel } from '../../lib/configLabels'
import { concreteModelChoices } from '../../lib/modelChoices'
import { claudeModelGroups, isClaudeCatalog } from '../../lib/modelGroups'
import { modelDetailsPreference } from '../model-catalog/detailsPreference'
import { isNewModel, listedModels } from '../model-catalog/match'
import { ModelDetails } from '../model-catalog/ModelDetails'
import { NewModelBadge } from '../model-catalog/NewModelBadge'
import { useModelCatalog } from '../model-catalog/useModelCatalog'

import { chatModelProvider } from './chatModelOrigin'
import { ChatProviderRail } from './ChatProviderRail'
import { FavoriteStar } from './FavoriteStar'
import { groupModelChoices, TOKEN_PASS_PREF_KEY } from './modelChoiceGroups'
import { isFavorite, toggleFavorite, useModelFavorites } from './modelFavorites'
import { useNumberShortcuts } from './useNumberShortcuts'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { ModelFavorite } from './modelFavorites'
import type { RefObject } from 'react'

/** The engine the middle column lists models for, to star them under. */
export type ModelEngine = { key: string; label: string }

export function ChatModelChoices({
  model,
  blocked,
  onSelect,
  runtimeId,
  teamId,
  searchRef,
  modelEngine,
  favoritesOnly = false,
  onEngine,
}: {
  model: SessionConfigOption
  blocked: boolean
  onSelect: (value: string) => void
  runtimeId?: string
  teamId?: string
  searchRef: RefObject<HTMLInputElement | null>
  /** Set in the column layout: models can be starred, numbered, and the engine rail replaces the provider one. */
  modelEngine?: ModelEngine
  favoritesOnly?: boolean
  /** Shows another engine, from a model starred under it. */
  onEngine?: (key: string) => void
}) {
  const [search, setSearch] = useState('')
  const [highlighted, setHighlighted] = useState<string>()
  const [providerFilter, setProviderFilter] = useState<string | null>(null)
  const favorites = useModelFavorites()
  const host = customProviderHost(useLocalRuntimeState(), runtimeId)
  const modelCatalog = useModelCatalog(teamId)
  const showDetails = modelDetailsPreference.use()
  // A custom provider's models are its own, whatever they are called.
  const catalog = host ? null : modelCatalog
  const { choices: offered, current } = concreteModelChoices(
    model.options.map((choice) => ({ ...choice, id: choice.value })),
    model.currentValue,
  )
  const starred = (value: string) =>
    modelEngine !== undefined && isFavorite(favorites, modelEngine.key, value)
  const allChoices = listedModels(
    catalog,
    offered,
    (choice) => choice.id === current || starred(choice.value),
  )
  const choices = favoritesOnly ? allChoices.filter((choice) => starred(choice.value)) : allChoices
  const { latest, older } =
    !host && isClaudeCatalog(model.options)
      ? claudeModelGroups(choices, modelChoiceLabel)
      : { latest: choices, older: [] }
  const providers = [
    ...new Set(choices.map((choice) => chatModelProvider(choice.name, choice.value, host))),
  ]
  const providerRail = !modelEngine && providers.length > 1
  const activeProvider =
    providerRail && providerFilter !== null && providers.includes(providerFilter)
      ? providerFilter
      : null
  const query = search.trim().toLowerCase()
  const legacy = new Set(older)
  const items = groupModelChoices({
    choices: [...latest, ...older],
    legacy,
    host,
    activeProvider,
    multipleProviders: activeProvider === null && providers.length > 1,
    query,
    tokenPassOn: readLocalStorage(TOKEN_PASS_PREF_KEY) !== 'off',
    labels: {
      model: t('Model'),
      older: t('More models'),
      other: t('Other models'),
      tokenPass: t('Vercel Token Pass'),
    },
  })
  const byValue = new Map(choices.map((choice) => [choice.value, choice]))
  const visible = items.flatMap((group) => group.items)
  const inspectedValue =
    visible.find((value) => value === highlighted) ??
    visible.find((value) => value === current) ??
    (visible.length === 1 ? visible[0] : undefined)
  const inspected = inspectedValue ? byValue.get(inspectedValue) : undefined
  const numbers = new Map(visible.slice(0, 9).map((value, index) => [value, index + 1]))
  const onNumberKey = useNumberShortcuts(
    Boolean(modelEngine),
    modelEngine ? visible : [],
    (value) => {
      if (!blocked) onSelect(value)
    },
  )
  const elsewhere: ModelFavorite[] =
    favoritesOnly && modelEngine
      ? favorites.filter(
          (entry) =>
            entry.engine !== modelEngine.key &&
            (!query || entry.label.toLowerCase().includes(query)),
        )
      : []

  return (
    <div className="flex min-h-0 flex-1 overflow-auto scrollbar-thin" onKeyDown={onNumberKey}>
      {providerRail && (
        <ChatProviderRail
          providers={providers}
          selected={activeProvider}
          onSelect={(provider) => {
            setProviderFilter(provider)
            setHighlighted(undefined)
          }}
        />
      )}
      <div
        className={clsx(
          'flex min-w-0 flex-1 flex-col',
          providerRail && 'border-s border-line-control/60',
        )}
      >
        <Combobox.Root
          inline
          autoHighlight
          items={items}
          filter={null}
          value={current ?? null}
          inputValue={search}
          onInputValueChange={(value) => {
            setSearch(value)
            setHighlighted(undefined)
          }}
          onItemHighlighted={(value) => {
            if (value) setHighlighted(value)
          }}
          onValueChange={(value) => {
            if (!blocked && value !== null) onSelect(value)
          }}
        >
          <div
            className={clsx(
              'flex shrink-0 items-center border-b border-line-control/60 px-2',
              modelEngine ? 'h-10' : 'py-1.5',
            )}
          >
            <ComboboxInput
              ref={searchRef}
              aria-label={t('Search models')}
              placeholder={t('Search models')}
              showTrigger={false}
              variant="ghost"
              className={modelEngine ? 'w-full' : undefined}
              endAdornment={<Search aria-hidden className="me-2 size-4 shrink-0 text-tertiary" />}
            />
            {showDetails && inspected && <ModelDetails choice={inspected} catalog={catalog} />}
          </div>
          {favoritesOnly && allChoices.length > 0 && choices.length === 0 && !query ? (
            <p role="status" className="shrink-0 px-3 py-2 text-[12.5px] text-tertiary">
              {t('Star a model to keep it here.')}
            </p>
          ) : (
            <ComboboxEmpty role="status" className="shrink-0 px-3">
              {t('No matching models')}
            </ComboboxEmpty>
          )}
          <ComboboxList
            aria-label={t('Select model')}
            className={clsx('min-h-12 p-1', modelEngine && '!max-h-none flex-1')}
          >
            {items.map(({ id, label, items: values }) => (
              <Combobox.Group key={id} items={values}>
                <Combobox.GroupLabel className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-tertiary">
                  <span className="truncate">{label}</span>
                  {host && <span>{t('Custom provider')}</span>}
                </Combobox.GroupLabel>
                <Combobox.Collection>
                  {(value: string) => {
                    const choice = byValue.get(value)
                    const number = numbers.get(value)
                    const name = choice && splitProvider(modelChoiceLabel(choice))[1]
                    const badge = choice && isNewModel(catalog, choice) && <NewModelBadge />

                    return (
                      choice && (
                        <div key={value} className="relative">
                          <ComboboxItem
                            value={value}
                            disabled={blocked}
                            aria-description={choice.description ?? undefined}
                            title={choice.description ?? undefined}
                            className={clsx('group rounded-md', showDetails && 'pe-10')}
                          >
                            <span className="flex w-full items-center gap-2">
                              <span className="min-w-0 flex-1 truncate">{name}</span>
                              {badge}
                              {modelEngine && (
                                <FavoriteStar
                                  on={starred(value)}
                                  onToggle={() =>
                                    toggleFavorite({
                                      engine: modelEngine.key,
                                      engineLabel: modelEngine.label,
                                      value,
                                      label: name ?? value,
                                    })
                                  }
                                />
                              )}
                              {modelEngine && number !== undefined && (
                                <Kbd combo={`mod+${String(number)}`} />
                              )}
                            </span>
                          </ComboboxItem>
                          {showDetails && (
                            <span className="absolute inset-y-0 end-2 flex items-center">
                              <ModelDetails choice={choice} catalog={catalog} inRow />
                            </span>
                          )}
                        </div>
                      )
                    )
                  }}
                </Combobox.Collection>
              </Combobox.Group>
            ))}
          </ComboboxList>
        </Combobox.Root>
        {elsewhere.length > 0 && (
          <div className="shrink-0 border-t border-line-control/60 p-1">
            <p className="px-2 py-1 text-xs text-tertiary">{t('On other engines')}</p>
            {elsewhere.map((entry) => (
              <button
                key={`${entry.engine}|${entry.value}`}
                type="button"
                onClick={() => onEngine?.(entry.engine)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-[13px] text-secondary outline-none hover:bg-state-hover focus-visible:bg-state-selected"
              >
                <span className="min-w-0 flex-1 truncate text-main">{entry.label}</span>
                <span className="shrink-0 text-xs">{entry.engineLabel}</span>
              </button>
            ))}
          </div>
        )}
        {host && teamId && (
          <button
            type="button"
            className="shrink-0 border-t border-line-control/60 px-3 py-2 text-start text-xs text-secondary hover:bg-state-hover focus-visible:outline-action-primary"
            onClick={() => openInApp(`/teams/${encodeURIComponent(teamId)}/agents`)}
          >
            {t('Edit custom provider…')}
          </button>
        )}
      </div>
    </div>
  )
}
