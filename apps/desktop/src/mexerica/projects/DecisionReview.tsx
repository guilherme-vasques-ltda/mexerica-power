import { useEffect, useRef } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { conditionText, replaceOperation } from './decision-values'
import { DecisionAudience } from './DecisionRevision'

import type { DecisionScope } from './decision-queries'
import type { DecisionPreview, DecisionProposal } from '../../../shared/mexerica/project-decisions'

type Preview = Extract<DecisionPreview, { status: 'preview' }>

export function DecisionReview({
  scope,
  preview,
  proposal,
  renewed,
  busy,
  onPreview,
}: {
  scope: DecisionScope
  preview: Preview
  proposal: DecisionProposal
  renewed: boolean
  busy: boolean
  onPreview: (proposal: DecisionProposal) => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [renewed])
  const before = preview.before?.decision
  const conditions = new Map([
    ...(before?.conditions ?? []).map((field) => [field.key, field.label] as const),
    ...preview.next.conditions.map((field) => [field.key, field.label] as const),
  ])
  const prevSummary = before ? (before.summary ?? before.legacyText) : preview.before?.text
  const omitted = (key: string) =>
    proposal.action === 'edit' &&
    (preview.omitted.includes(key) ||
      proposal.conditions.some((item) => item.action === 'remove' && item.key === key))

  return (
    <div className="space-y-3">
      <DecisionAudience teamId={scope.teamId} project={preview.project} />
      <h3 ref={heading} className="font-semibold" tabIndex={-1}>
        {preview.next.subject}
      </h3>
      {renewed && (
        <p role="status" className="text-secondary">
          {t('Review the updated preview.')}
        </p>
      )}
      <PreviewLine
        label={t('Summary')}
        before={prevSummary}
        after={preview.next.summary ?? preview.next.legacyText}
        busy={busy}
        choose={
          prevSummary && proposal.action === 'edit' && !proposal.summary
            ? (keep) => {
                const { removeSummary: _removed, ...edit } = proposal

                onPreview({ ...edit, ...(!keep ? { removeSummary: true } : {}) })
              }
            : undefined
        }
      />
      <PreviewLine
        label={t('Responsible')}
        before={before?.responsible}
        after={preview.next.responsible}
        busy={busy}
        choose={
          before?.responsible &&
          proposal.action === 'edit' &&
          proposal.responsible?.action !== 'set'
            ? (keep) =>
                onPreview({ ...proposal, responsible: { action: keep ? 'keep' : 'remove' } })
            : undefined
        }
      />
      {[...conditions].map(([key, label]) => (
        <PreviewLine
          key={key}
          label={label}
          before={before?.conditions.filter((field) => field.key === key).map(conditionText)[0]}
          after={preview.next.conditions.filter((field) => field.key === key).map(conditionText)[0]}
          busy={busy}
          choose={
            omitted(key) && proposal.action === 'edit'
              ? (keep) =>
                  onPreview({
                    ...proposal,
                    conditions: replaceOperation(
                      proposal.conditions,
                      key,
                      keep ? undefined : { action: 'remove', key },
                    ),
                  })
              : undefined
          }
        />
      ))}
      <p className="text-[12px] text-secondary">
        {t('Reason')} — {preview.reason}
      </p>
    </div>
  )
}

function PreviewLine({
  label,
  before,
  after,
  choose,
  busy,
}: {
  label: string
  before?: string
  after?: string
  choose?: (keep: boolean) => void
  busy: boolean
}) {
  if (!before && !after) return null

  return (
    <div className="grid min-w-0 grid-cols-2 items-start gap-x-4 gap-y-2 rounded-lg bg-surface-sunken p-2.5 text-[12px] [overflow-wrap:anywhere]">
      <p className="col-span-full font-medium">{label}</p>
      <div className="min-w-0">
        <p className="text-secondary">{t('Before')}</p>
        {before ?? t('None')}
      </div>
      <div className="min-w-0">
        <p className="text-secondary">{t('After')}</p>
        {before && after && before !== after ? (
          <span className="rounded bg-state-selected px-1 font-medium text-link">{after}</span>
        ) : (
          (after ?? t('None'))
        )}
      </div>
      {choose && (
        <div className="col-span-full justify-self-end">
          <AppSelect
            disabled={busy}
            size="sm"
            ariaLabel={label}
            value={after ? 'keep' : 'remove'}
            options={[
              { value: 'keep', label: t('Keep') },
              { value: 'remove', label: t('Remove') },
            ]}
            onValueChange={(value) => choose(value === 'keep')}
          />
        </div>
      )}
    </div>
  )
}
