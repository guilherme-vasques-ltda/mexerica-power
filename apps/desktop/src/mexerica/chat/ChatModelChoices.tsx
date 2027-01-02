// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Combobox } from '@base-ui/react/combobox'
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { Search } from 'lucide-react'
import { useRef, useState } from 'react'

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
import { HighlightedModelDetails } from '../model-catalog/HighlightedModelDetails'
import { isNewModel, listedModels } from '../model-catalog/match'
import { ModelDetailsCard, ModelDetailsRowButton } from '../model-catalog/ModelDetails'
import { NewModelBadge } from '../model-catalog/NewModelBadge'
import { useModelCatalog } from '../model-catalog/useModelCatalog'

import { chatModelProvider } from './chatModelOrigin'
import { ChatProviderRail } from './ChatProviderRail'
import { FavoriteStar } from './FavoriteStar'
import { groupModelChoices, TOKEN_PASS_PREF_KEY } from './modelChoiceGroups'
import { ModelGroupName } from './ModelGroupName'
import { isFavorite, toggleFavorite, useModelFavorites } from './modelFavorites'
import { OtherEngineFavorites } from './OtherEngineFavorites'
import { useNumberShortcuts } from './useNumberShortcuts'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { ModelChoice } from '../model-catalog/match'
import type { ModelFavorite } from './modelFavorites'
import type { RefObject } from 'react'

/** The engine the middle column lists models for, to star them under. */
export type ModelEngine = { key: string; label: string }

export function ChatModelChoices({
  model,
  blocked,
  onSelect,
  runtimeId,
  provider,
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
  /** The program behind `runtimeId`. */
  provider?: string
  teamId?: string
  searchRef: RefObject<HTMLInputElement | null>
  /** Set in the column layout: models can be starred, numbered, and the engine rail replaces the provider one. */
  modelEngine?: ModelEngine
  favoritesOnly?: boolean
  /** Shows another engine, from a model starred under it. */
  onEngine?: (key: string) => void
}) {
  const [search, setSearch] = useState('')
  const highlight = useRef<(value?: string) => void>(null)
  const [details] = useState(() => Popover.createHandle<ModelChoice>())
  const [providerFilter, setProviderFilter] = useState<string | null>(null)
  const favorites = useModelFavorites()
  const host = customProviderHost(useLocalRuntimeState(), runtimeId)
  const modelCatalog = useModelCatalog(teamId)
  // A custom provider's models are its own, whatever they are called.
  const catalog = host ? null : modelCatalog
  // With no public list there is nothing to tell.
  const showDetails = modelDetailsPreference.use() && catalog !== null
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
            highlight.current?.()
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
            highlight.current?.()
          }}
          onItemHighlighted={(value) => {
            if (value) highlight.current?.(value)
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
            {showDetails && (
              <HighlightedModelDetails
                report={highlight}
                handle={details}
                visible={visible}
                byValue={byValue}
                current={current}
              />
            )}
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
                  <ModelGroupName label={label} first={host ? undefined : byValue.get(values[0])} />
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
                            <ModelDetailsRowButton choice={choice} handle={details} />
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
        {showDetails && <ModelDetailsCard handle={details} {...{ catalog, runtimeId, provider }} />}
        <OtherEngineFavorites entries={elsewhere} onEngine={onEngine} />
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
