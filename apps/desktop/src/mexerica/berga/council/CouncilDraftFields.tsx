import { t } from '../../../i18n'

import type { CouncilDraft } from '../../../../shared/mexerica/council'

const fieldClass =
  'w-full min-w-0 rounded-md border border-line-control bg-surface-sheet px-2.5 py-1.5 text-[13px] text-primary outline-none focus-visible:ring-1 focus-visible:ring-line-focus'

export const councilFieldClass = fieldClass

type DraftFields = Pick<CouncilDraft, 'question' | 'options' | 'facts' | 'constraints'>

type LineField = {
  value: string[]
  label: string
  hint: string
  onChange: (value: string[]) => void
}

function Lines({ value, label, hint, onChange }: LineField) {
  return (
    <label className="grid gap-1">
      <span className="font-medium">{label}</span>
      <span className="text-[12px] text-secondary">{hint}</span>
      <textarea
        className={fieldClass}
        rows={2}
        value={value.join('\n')}
        onChange={(event) => onChange(event.target.value.split('\n'))}
      />
    </label>
  )
}

export function CouncilDraftFields({
  draft,
  onChange,
}: {
  draft: CouncilDraft
  onChange: (draft: CouncilDraft) => void
}) {
  const set = <K extends keyof DraftFields>(key: K, value: DraftFields[K]) =>
    onChange({ ...draft, [key]: value })

  return (
    <>
      <label className="grid gap-1">
        <span className="font-medium">{t('Question')}</span>
        <textarea
          className={fieldClass}
          rows={3}
          maxLength={1200}
          value={draft.question}
          onChange={(event) => set('question', event.target.value)}
        />
      </label>
      <Lines
        value={draft.options}
        label={t('Alternatives')}
        hint={t('Enter 2–5 different alternatives, one per line.')}
        onChange={(value) => set('options', value)}
      />
      <Lines
        value={draft.facts}
        label={t('Facts')}
        hint={t('Up to 10 facts, one per line. Optional.')}
        onChange={(value) => set('facts', value)}
      />
      <Lines
        value={draft.constraints}
        label={t('Decision constraints')}
        hint={t('Up to 8 constraints, one per line. Optional.')}
        onChange={(value) => set('constraints', value)}
      />
    </>
  )
}

export function CouncilDraftSummary({ draft }: { draft: DraftFields }) {
  return (
    <dl className="grid gap-2 wrap-anywhere text-[13px]">
      <div>
        <dt className="font-medium">{t('Question')}</dt>
        <dd className="whitespace-pre-wrap text-secondary">{draft.question}</dd>
      </div>
      {(
        [
          [t('Alternatives'), draft.options],
          [t('Facts'), draft.facts],
          [t('Decision constraints'), draft.constraints],
        ] as const
      ).map(([label, entries]) => (
        <div key={label}>
          <dt className="font-medium">{label}</dt>
          <dd className="text-secondary">
            {entries.length ? (
              <ul className="list-disc space-y-1 ps-5">
                {entries.map((line, index) => (
                  <li key={index} className="whitespace-pre-wrap">
                    {line}
                  </li>
                ))}
              </ul>
            ) : (
              t('None')
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
