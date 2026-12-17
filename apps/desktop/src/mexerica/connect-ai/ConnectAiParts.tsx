import clsx from 'clsx'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { urlProblem } from '../../views/settings/customProviderDraft'
import { inputClasses } from '../../views/settings/styles'

import { useBotsOn } from './bots'

import type { CardsDraft } from './connectAiDraft'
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
      <AppSelect
        key={String(available)}
        ariaLabel={t('Model')}
        disabled={saving}
        placeholder={t('Model unavailable')}
        value={available ? model : ''}
        onValueChange={(next) => {
          if (next) choose(next)
        }}
        options={models.map((id) => ({ value: id, label: id }))}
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
  onRename,
  onReplace,
  onRemove,
}: {
  profile: LocalEngine['profiles'][number]
  teamId?: string
  ready: boolean
  disabled: boolean
  onRename: (name: string) => Promise<boolean>
  onReplace: () => void
  onRemove: () => void
}) {
  const [name, setName] = useState<string>()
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
}: {
  cards: CardsDraft
  saving: boolean
  change: (next: CardsDraft) => void
  setKey: (key: string) => void
  apiKey: string
}) {
  const { url } = cards

  return (
    <>
      {' '}
      {cards.selected === 'other' && (
        <Field
          label={t('Address')}
          hint={
            url.trim()
              ? urlProblem(url, true)
              : t('The address of the AI’s API, as its documentation shows it.')
          }
        >
          <input
            type="url"
            spellCheck={false}
            disabled={saving}
            value={url}
            placeholder="https://"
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
