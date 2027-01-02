import clsx from 'clsx'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { urlProblem } from '../../views/settings/customProviderDraft'
import { inputClasses } from '../../views/settings/styles'

import { useBotsOn } from './bots'
import { cardName } from './cardName'
import { providerEndpoint } from './catalog'
import { ConnectionModels } from './ConnectionModels'
import { GoogleAccessFor } from './GoogleAccess'
import { ProviderLogo } from './logos/ProviderLogo'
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

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="text-sm font-semibold text-main">{title}</h3>
      {children}
    </section>
  )
}

/** One connection as its own page: its name, its models, the Bots that use it and its key. */
export function ConnectionDetail({
  profile,
  teamId,
  ready,
  disabled,
  canChooseModels,
  heading: Heading = 'h1',
  keyForm,
  onRename,
  onReplace,
  onRemove,
}: {
  profile: LocalEngine['profiles'][number]
  teamId?: string
  ready: boolean
  disabled: boolean
  canChooseModels: boolean
  heading?: 'h1' | 'h2'
  /** The form that takes a new key, while one is being typed. */
  keyForm?: ReactNode
  onRename: (name: string) => Promise<boolean>
  onReplace: () => void
  onRemove: () => void
}) {
  const [name, setName] = useState<string>()
  const bots = useBotsOn(teamId, profile.runtimeId)
  const count = profile.models?.length ?? 0

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <ProviderLogo id={profile.card} name={cardName(profile.card)} />
        <div className="min-w-0 flex-1">
          <Heading className="break-words text-[20px] font-semibold text-main">
            {profile.label}
          </Heading>
          <p className={clsx('text-xs', ready ? 'text-success' : 'text-tertiary')}>
            {ready ? t('Ready') : t('Unavailable right now')}
            {count > 0 && (
              <span className="text-tertiary">
                {' · '}
                {count === 1 ? t('Serves 1 model') : t('Serves {count} models', { count })}
              </span>
            )}
          </p>
        </div>
        <span className="flex flex-wrap gap-1">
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
            aria-label={t('Remove {name}', { name: profile.label })}
            onClick={onRemove}
          >
            {t('Remove')}
          </Button>
        </span>
      </div>
      {name !== undefined && (
        <div className="max-w-xl space-y-2">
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
      {canChooseModels && !disabled && (
        <Part title={t('Models')}>
          <ConnectionModels instanceId={profile.instanceId} teamId={teamId} />
        </Part>
      )}
      <Part title={t('Bots that use it')}>
        <p className="text-xs text-secondary">
          {bots.length
            ? bots.join(', ')
            : t('No Bot uses this connection yet. Pick it in a Bot to use it.')}
        </p>
      </Part>
      <GoogleAccessFor profile={profile} teamId={teamId} disabled={disabled} />
      {profile.kind === 'card' && (
        <Part title={t('Access key')}>
          {keyForm ?? (
            <Button
              size="sm"
              variant="secondary"
              type="button"
              disabled={disabled}
              aria-label={`${t('Replace key')} · ${profile.label}`}
              onClick={onReplace}
            >
              {t('Replace key')}
            </Button>
          )}
        </Part>
      )}
    </div>
  )
}

export function ConnectionFields({
  cards,
  saving,
  change,
  setKey,
  apiKey,
  entry,
  invalid = false,
}: {
  cards: CardsDraft
  saving: boolean
  change: (next: CardsDraft) => void
  setKey: (key: string) => void
  apiKey: string
  entry?: ConnectAiProvider
  invalid?: boolean
}) {
  const { url } = cards
  const invalidEndpoint = entry?.endpoint && url.trim() && !providerEndpoint(entry, url)

  return (
    <>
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
      <Field label={t('Access key')}>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          disabled={saving}
          value={apiKey}
          aria-invalid={invalid || undefined}
          onChange={(event) => setKey(event.target.value)}
          className={clsx(inputClasses, 'font-mono', invalid && '!border-error')}
        />
      </Field>
    </>
  )
}
