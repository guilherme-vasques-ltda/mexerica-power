import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import type { RouteDraft, SetDraft } from './route-model'
import type { ReactNode } from 'react'

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = `berga-route-${label.replace(/\W+/gu, '-').toLowerCase()}`

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[12px] font-medium text-secondary">
        {label}
      </label>
      {children(id)}
    </div>
  )
}

/** The model, the monthly limits and the one-line summary of a Bot's rule. */
export function RouteLimits({
  draft,
  setDraft,
  limitsOnly,
}: {
  draft: RouteDraft
  setDraft: SetDraft
  limitsOnly?: boolean
}) {
  const input = `${fieldClass} h-8`

  return (
    <div className="grid grid-cols-1 gap-2 @[28rem]:grid-cols-2">
      {!limitsOnly && (
        <Field label={t('Model')}>
          {(id) => (
            <input
              id={id}
              className={input}
              value={draft.model}
              placeholder={t('The Bot’s own')}
              onChange={(event) => setDraft({ ...draft, model: event.target.value })}
            />
          )}
        </Field>
      )}
      <Field label={t('Runs per month')}>
        {(id) => (
          <input
            id={id}
            type="number"
            min={1}
            max={10000}
            step={1}
            className={input}
            value={draft.maxRuns}
            placeholder={t('No limit')}
            onChange={(event) => setDraft({ ...draft, maxRuns: event.target.value })}
          />
        )}
      </Field>
      <Field label={t('Spend per month (US$)')}>
        {(id) => (
          <input
            id={id}
            type="number"
            min={0.01}
            step={0.01}
            className={input}
            value={draft.maxCost}
            placeholder={t('No limit')}
            onChange={(event) => setDraft({ ...draft, maxCost: event.target.value })}
          />
        )}
      </Field>
      {!limitsOnly && (
        <Field label={t('One line for Berga and teammates')}>
          {(id) => (
            <input
              id={id}
              maxLength={200}
              className={input}
              value={draft.summary}
              onChange={(event) => setDraft({ ...draft, summary: event.target.value })}
            />
          )}
        </Field>
      )}
    </div>
  )
}
