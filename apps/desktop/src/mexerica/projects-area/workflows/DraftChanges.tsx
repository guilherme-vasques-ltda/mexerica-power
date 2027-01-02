import { t } from '../../../i18n'

import { summarizeDraftChanges } from './draft-steps'

import type { DraftStep } from './draft-steps'

export function DraftChanges({
  before,
  after,
  renamed,
}: {
  before: DraftStep[]
  after: DraftStep[]
  renamed: boolean
}) {
  const { changes, reordered } = summarizeDraftChanges(before, after)
  const labels = {
    added: t('Step added'),
    removed: t('Step removed'),
    edited: t('Step edited'),
  }

  return (
    <section aria-label={t('Changes')} className="space-y-1 rounded-md bg-surface-sunken p-3">
      <p className="font-medium text-main">{t('Changes')}</p>
      {renamed || reordered || changes.length > 0 ? (
        <ul className="space-y-1">
          {renamed && <li>{t('Workflow renamed')}</li>}
          {reordered && <li>{t('Step order changed')}</li>}
          {changes.map(({ step, kind }) => (
            <li key={step.key} className="flex flex-wrap gap-x-2">
              <span>{labels[kind]}</span>
              <span className="min-w-0 break-words font-medium text-main" dir="auto">
                {step.title.trim() || t('Untitled')}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('No changes yet')}</p>
      )}
    </section>
  )
}
