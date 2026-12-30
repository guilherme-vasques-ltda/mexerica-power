import { t } from '../../../i18n'

import type { WorkflowProof, WorkflowRun, WorkflowVerdictItem } from './model'

function resultStatus(status: WorkflowProof['status']): string {
  switch (status) {
    case 'withheld':
      return t('Result withheld')
    case 'empty':
      return t('No output.')
    case 'skipped':
      return t('Skipped by a person')
    case 'unverified':
      return t('Result source unverified')
    default:
      return t('Result not recorded')
  }
}

function CheckResults({ step, items }: { step: string; items: readonly WorkflowVerdictItem[] }) {
  if (items.length === 0) return null

  return (
    <div className="space-y-1">
      <p className="break-words text-[12px] font-medium text-secondary">
        {t('Check results for {step}', { step })}
      </p>
      <ul className="space-y-1 text-[12px] text-secondary">
        {items.map((item, index) => (
          <li
            key={`${item.item}:${item.state}:${String(index)}`}
            className="break-words"
            dir="auto"
          >
            <span className="font-medium text-main">{item.item}</span> <span>{item.state}</span>
            {item.reason && <span> · {item.reason}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function RunResult({ run, approval = false }: { run: WorkflowRun; approval?: boolean }) {
  if (run.repair?.mine === false) return null
  const { proof, verdictOrigin } = run

  if (proof === undefined && (run.lastOutput || run.lastVerdict))
    return <p className="text-[12px] text-secondary">{t('Result source unverified')}</p>
  if (!proof) return null
  const step = run.stages?.find((stage) => stage.key === proof.stageKey)?.title

  if (!step) return null
  const receipt =
    'attempt' in proof
      ? run.receipts?.find(
          (row) =>
            row.stageKey === proof.stageKey &&
            row.attempt === proof.attempt &&
            row.round === proof.round &&
            row.status === proof.status &&
            row.completion === proof.completion,
        )
      : undefined
  const verdict =
    receipt?.status === 'recorded' &&
    receipt.completion !== 'confirmed' &&
    verdictOrigin?.stageKey === receipt.stageKey &&
    verdictOrigin.attempt === receipt.attempt &&
    verdictOrigin.round === receipt.round &&
    run.lastVerdict?.recordedAt === receipt.at
      ? run.lastVerdict.items
      : []

  if (!approval)
    return proof.status === 'unverified' ? (
      <p className="text-[12px] text-secondary">{t('Result source unverified')}</p>
    ) : (
      <CheckResults step={step} items={verdict} />
    )

  const label = t('Result from {step}', { step })

  return (
    <div className="space-y-1.5">
      {receipt?.status === 'recorded' ? (
        <details className="text-[12.5px]">
          <summary className="w-fit cursor-pointer select-none break-words rounded text-[12px] font-medium text-secondary outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus">
            {label}
          </summary>
          <p
            dir="auto"
            className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-secondary"
          >
            {receipt.output}
          </p>
        </details>
      ) : (
        <p className="break-words text-[12px] text-secondary">
          <span className="font-medium">{label}</span> ·{' '}
          {resultStatus(receipt?.status ?? proof.status)}
        </p>
      )}
      {receipt?.completion === 'confirmed' && (
        <p className="text-[12px] text-secondary">{t('Checked by a person')}</p>
      )}
      <CheckResults step={step} items={verdict} />
    </div>
  )
}
