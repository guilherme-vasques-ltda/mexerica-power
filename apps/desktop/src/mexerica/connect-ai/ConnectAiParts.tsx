import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { urlProblem } from '../../views/settings/customProviderDraft'
import { inputClasses } from '../../views/settings/styles'

import type { CardsDraft } from './connectAiDraft'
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
  name,
  host,
  bots,
  onReplace,
  onRemove,
}: {
  name: string
  /** The address of an "other" AI, which its name alone does not tell. */
  host: string | undefined
  bots: string[]
  onReplace: () => void
  onRemove: () => void
}) {
  return (
    <div className="space-y-2 rounded-lg border border-line-control px-3 py-2.5 text-[13px]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-secondary">{host ? `${t('Key set')} · ${host}` : t('Key set')}</span>
        <span className="flex gap-1">
          <Button size="sm" variant="ghost" type="button" onClick={onReplace}>
            {t('Replace')}
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={onRemove}>
            {t('Remove')}
          </Button>
        </span>
      </div>
      <p className="text-xs text-tertiary">
        {bots.length
          ? t('Used by: {bots}', { bots: bots.join(', ') })
          : t('No Bot uses {name} yet. Pick it as a Bot’s runtime.', { name })}
      </p>
    </div>
  )
}

export function ConnectionFields({
  cards,
  enabled,
  saving,
  change,
  setKey,
  apiKey,
}: {
  cards: CardsDraft
  enabled: boolean
  saving: boolean
  change: (next: CardsDraft) => void
  setKey: (key: string) => void
  apiKey: string
}) {
  const { url, model } = cards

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
      {!enabled && cards.selected === 'other' && (
        <Field
          label={t('Model (optional)')}
          hint={t('Leave it empty to use the models the AI lists.')}
        >
          <input
            spellCheck={false}
            value={model}
            onChange={(event) => change({ ...cards, model: event.target.value.trim() })}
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
