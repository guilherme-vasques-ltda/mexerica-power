// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Combobox } from '@base-ui/react/combobox'
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { Search } from 'lucide-react'
import { useRef, useState } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { customProviderHost } from '../../components/agent/panel/customProviderHost'
import { splitProvider } from '../../components/agent/panel/modelSelectorParts'
import {
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../../components/ui/combobox'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { t } from '../../i18n'
import { modelChoiceLabel } from '../../lib/configLabels'
import { concreteModelChoices } from '../../lib/modelChoices'
import { claudeModelGroups, isClaudeCatalog } from '../../lib/modelGroups'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { ReactNode, RefObject } from 'react'

export function ChatModelPicker({
  model,
  open,
  setOpen,
  blocked,
  onSelect,
  runtimeId,
  teamId,
  trigger,
  chipRef,
  menuRef,
  finalFocus,
  footer,
}: {
  model: SessionConfigOption
  open: boolean
  setOpen: (open: boolean) => void
  blocked: boolean
  onSelect: (value: string) => void
  runtimeId?: string
  teamId?: string
  trigger: ReactNode
  chipRef: RefObject<HTMLButtonElement | null>
  menuRef: RefObject<HTMLDivElement | null>
  finalFocus: () => boolean | HTMLElement
  footer: ReactNode
}) {
  const searchRef = useRef<HTMLInputElement>(null)

  useSuspendTitlebarDrag(open)

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {trigger}
      <Popover.Portal>
        <Popover.Positioner
          anchor={chipRef}
          align="end"
          side="top"
          sideOffset={8}
          collisionPadding={12}
          className="z-[1000]"
        >
          <Popover.Popup
            ref={menuRef}
            initialFocus={searchRef}
            finalFocus={finalFocus}
            aria-label={t('Select model')}
            className={({ open: shown, transitionStatus }) =>
              clsx(
                't-dropdown titlebar-no-drag flex max-h-[min(var(--available-height),29rem)] w-[min(22rem,var(--available-width))] flex-col overflow-auto scrollbar-thin rounded-xl border border-line-control/60 bg-main shadow-xl outline-none',
                shown && 'is-open',
                transitionStatus === 'ending' && 'is-closing',
              )
            }
            style={{ transformOrigin: 'var(--transform-origin)' }}
          >
            <ChatModelChoices {...{ model, blocked, onSelect, runtimeId, teamId, searchRef }} />
            {footer}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function ChatModelChoices({
  model,
  blocked,
  onSelect,
  runtimeId,
  teamId,
  searchRef,
}: {
  model: SessionConfigOption
  blocked: boolean
  onSelect: (value: string) => void
  runtimeId?: string
  teamId?: string
  searchRef: RefObject<HTMLInputElement | null>
}) {
  const [search, setSearch] = useState('')
  const [providerFilter, setProviderFilter] = useState<string | null>(null)
  const host = customProviderHost(useLocalRuntimeState(), runtimeId)
  const { choices, current } = concreteModelChoices(
    model.options.map((choice) => ({ ...choice, id: choice.value })),
    model.currentValue,
  )
  const { latest, older } =
    !host && isClaudeCatalog(model.options)
      ? claudeModelGroups(choices, modelChoiceLabel)
      : { latest: choices, older: [] }
  const groups = new Map<string, { id: string; label: string; items: string[] }>()
  const providers = [...new Set(choices.map((choice) => host ?? splitProvider(choice.name)[0]))]
  const query = search.trim().toLowerCase()
  const legacy = new Set(older)

  for (const choice of [...latest, ...older]) {
    const provider = host ?? splitProvider(choice.name)[0]

    if (providerFilter !== null && provider !== providerFilter) continue
    if (
      query &&
      ![provider, choice.name, modelChoiceLabel(choice), choice.value].some((text) =>
        text.toLowerCase().includes(query),
      )
    )
      continue
    const isOlder = legacy.has(choice)
    const id = isOlder ? 'older' : `provider:${provider}`
    const group = groups.get(id)

    if (group) group.items.push(choice.value)
    else
      groups.set(id, {
        id,
        label: isOlder ? t('More models') : provider || t('Model'),
        items: [choice.value],
      })
  }
  const items = [...groups.values()]
  const byValue = new Map(choices.map((choice) => [choice.value, choice]))

  return (
    <>
      {providers.length > 1 && (
        <div
          role="group"
          aria-label={t('Providers')}
          className="flex shrink-0 flex-wrap gap-1 border-b border-line-control/60 px-2 py-1.5"
        >
          {[null, ...providers].map((provider) => (
            <button
              key={provider === null ? 'all' : `provider:${provider}`}
              type="button"
              aria-pressed={providerFilter === provider}
              className="max-w-full truncate rounded-md px-2 py-1 text-xs text-secondary hover:bg-state-hover focus-visible:outline-action-primary aria-pressed:bg-state-selected aria-pressed:text-main"
              onClick={() => setProviderFilter(provider)}
            >
              {provider === null ? t('All providers') : provider || t('Other models')}
            </button>
          ))}
        </div>
      )}
      <Combobox.Root
        inline
        autoHighlight
        items={items}
        filter={null}
        value={current ?? null}
        inputValue={search}
        onInputValueChange={setSearch}
        onValueChange={(value) => {
          if (!blocked && value !== null) onSelect(value)
        }}
      >
        <div className="shrink-0 border-b border-line-control/60 px-2 py-1.5">
          <ComboboxInput
            ref={searchRef}
            aria-label={t('Search models')}
            placeholder={t('Search models')}
            showTrigger={false}
            variant="ghost"
            endAdornment={<Search aria-hidden className="mr-2 size-4 shrink-0 text-tertiary" />}
          />
        </div>
        <ComboboxEmpty role="status" className="shrink-0 px-3">
          {t('No matching models')}
        </ComboboxEmpty>
        <ComboboxList aria-label={t('Select model')} className="min-h-12 p-1">
          {items.map(({ id, label, items: values }) => (
            <Combobox.Group key={id} items={values}>
              <Combobox.GroupLabel className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-tertiary">
                <span className="truncate">{label}</span>
                {host && <span>{t('Custom provider')}</span>}
              </Combobox.GroupLabel>
              <Combobox.Collection>
                {(value: string) => {
                  const choice = byValue.get(value)

                  return (
                    choice && (
                      <ComboboxItem
                        key={value}
                        value={value}
                        disabled={blocked}
                        aria-description={choice.description ?? undefined}
                        title={choice.description ?? undefined}
                        className="rounded-md"
                      >
                        {splitProvider(modelChoiceLabel(choice))[1]}
                      </ComboboxItem>
                    )
                  )
                }}
              </Combobox.Collection>
            </Combobox.Group>
          ))}
        </ComboboxList>
      </Combobox.Root>
      {host && teamId && (
        <button
          type="button"
          className="shrink-0 border-t border-line-control/60 px-3 py-2 text-left text-xs text-secondary hover:bg-state-hover focus-visible:outline-action-primary"
          onClick={() => openInApp(`/teams/${encodeURIComponent(teamId)}/agents`)}
        >
          {t('Edit custom provider…')}
        </button>
      )}
    </>
  )
}
