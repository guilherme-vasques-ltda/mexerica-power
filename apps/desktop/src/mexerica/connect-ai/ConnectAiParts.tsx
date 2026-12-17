import clsx from 'clsx'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { urlProblem } from '../../views/settings/customProviderDraft'
import { inputClasses } from '../../views/settings/styles'

import { useBotsOn } from './bots'
import { providerEndpoint } from './catalog'
import { ConnectionModels } from './ConnectionModels'
import { SearchableModelSelect } from './SearchableModelSelect'

import type { CardsDraft } from './connectAiDraft'
import type { ConnectAiProvider } from './catalog'
import type { LocalEngine } from '../engine/contract'
import type { ReactNode } from 'react'

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[13px] font-medium text-main">{label}</span>
      {children}
      {hint && <span className="block text-xs text-tertiary">{hint}</span>}
    </label>
  )
}

export function ManagedModelPicker({
  models,
  model,
  saving,
  choose,
}: {
  models: string[]
  model: string
  saving: boolean
  choose: (model: string) => void
}) {
  const available = models.includes(model)

  return (
    <Field label={t('Model')}>
      <SearchableModelSelect
        key={String(available)}
        disabled={saving}
        unavailable={!available}
        value={available ? model : ''}
        onChange={(next) => {
          if (next) choose(next)
        }}
        models={models}
      />
    </Field>
  )
}

/** A connected card: its key is set; it can take a new one or leave this computer. */
export function ConnectedCard({
  profile,
  teamId,
  ready,
  disabled,
  canChooseModels,
  onRename,
  onReplace,
  onRemove,
}: {
  profile: LocalEngine['profiles'][number]
  teamId?: string
  ready: boolean
  disabled: boolean
  canChooseModels: boolean
  onRename: (name: string) => Promise<boolean>
  onReplace: () => void
  onRemove: () => void
}) {
  const [name, setName] = useState<string>()
  const [modelsOpen, setModelsOpen] = useState(false)
  const bots = useBotsOn(teamId, profile.runtimeId)

  return (
    <li className="space-y-2 rounded-lg border border-line-control px-3 py-2.5 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="break-words font-medium text-main">{profile.label}</div>
          <div className="text-xs text-secondary">
            {ready ? t('Key set') : t('Engine unavailable')}
          </div>
        </div>
        <span className="flex flex-wrap gap-1">
          {canChooseModels && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              disabled={disabled}
              aria-expanded={modelsOpen}
              onClick={() => setModelsOpen(!modelsOpen)}
            >
              {t('Models')}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={disabled}
            aria-label={t('Rename {name}', { name: profile.label })}
            onClick={() => setName(profile.label)}
          >
            {t('Rename')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={disabled}
            aria-label={`${t('Replace')} · ${profile.label}`}
            onClick={onReplace}
          >
            {t('Replace')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={disabled}
            aria-label={t('Remove {name}', { name: profile.label })}
            onClick={onRemove}
          >
            {t('Remove')}
          </Button>
        </span>
      </div>
      {name !== undefined && (
        <div className="space-y-2">
          <Field label={t('Connection name')}>
            <input
              className={inputClasses}
              disabled={disabled}
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              type="button"
              disabled={disabled}
              onClick={() => setName(undefined)}
            >
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              type="button"
              disabled={disabled || !name.trim() || name.trim() === profile.label}
              onClick={() => void onRename(name).then((saved) => saved && setName(undefined))}
            >
              {t('Save')}
            </Button>
          </div>
        </div>
      )}
      {canChooseModels && modelsOpen && !disabled && (
        <ConnectionModels instanceId={profile.instanceId} teamId={teamId} />
      )}
      <p className="text-xs text-tertiary">
        {bots.length
          ? t('Used by: {bots}', { bots: bots.join(', ') })
          : t('No Bot uses {name} yet. Pick it as a Bot’s runtime.', { name: profile.label })}
      </p>
    </li>
  )
}

export function ConnectionFields({
  cards,
  saving,
  change,
  setKey,
  apiKey,
  entry,
}: {
  cards: CardsDraft
  saving: boolean
  change: (next: CardsDraft) => void
  setKey: (key: string) => void
  apiKey: string
  entry?: ConnectAiProvider
}) {
  const { url } = cards
  const invalidEndpoint = entry?.endpoint && url.trim() && !providerEndpoint(entry, url)

  return (
    <>
      {' '}
      {(cards.selected === 'other' || entry?.endpoint) && (
        <Field
          label={t('Address')}
          hint={
            url.trim()
              ? (urlProblem(url, true) ??
                (invalidEndpoint
                  ? t('Use the endpoint format shown for this provider.')
                  : undefined))
              : t('The address of the AI’s API, as its documentation shows it.')
          }
        >
          <input
            type="url"
            spellCheck={false}
            disabled={saving}
            value={url}
            placeholder={entry?.endpoint ? entry.baseUrl : 'https://'}
            onChange={(event) => change({ ...cards, url: event.target.value })}
            className={clsx(inputClasses, 'font-mono')}
          />
        </Field>
      )}
      <Field label={t('API key')}>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          disabled={saving}
          value={apiKey}
          onChange={(event) => setKey(event.target.value)}
          className={clsx(inputClasses, 'font-mono')}
        />
      </Field>
    </>
  )
}
