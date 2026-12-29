import { ChevronRight } from 'lucide-react'

import { locale, t } from '../../../i18n'

import { CouncilDraftSummary } from './CouncilDraftFields'
import { councilStage, evidenceMissing } from './labels'

import type {
  CouncilCriterion,
  CouncilEvidence,
  CouncilOpinion,
  CouncilReply,
  CouncilRequest,
} from '../../../../shared/mexerica/council'
import type { ReactNode } from 'react'

export function CouncilDisclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group text-[13px]">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded text-link outline-none focus-visible:ring-1 focus-visible:ring-line-focus">
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 group-open:rotate-90 rtl:-scale-x-100"
        />
        {label}
      </summary>
      <div className="mt-2 grid gap-3 ps-4">{children}</div>
    </details>
  )
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="text-[13px]">
      <dt className="font-medium">{label}</dt>
      <dd className="whitespace-pre-wrap wrap-anywhere text-secondary">{children}</dd>
    </div>
  )
}

const number = (value: number) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 16 }).format(value)

export function CriterionSummary({ criterion }: { criterion: CouncilCriterion }) {
  return (
    <dl className="grid gap-2">
      <DetailField label={t('Question')}>{criterion.question}</DetailField>
      <DetailField label={t('Reported source')}>{criterion.source}</DetailField>
      {'kind' in criterion ? (
        <DetailField label={t('Criterion')}>
          {criterion.metric} ·{' '}
          {criterion.operator === 'gte'
            ? t('At least {value} {unit}', {
                value: number(criterion.threshold),
                unit: criterion.unit,
              })
            : t('At most {value} {unit}', {
                value: number(criterion.threshold),
                unit: criterion.unit,
              })}
        </DetailField>
      ) : (
        <DetailField label={t('Minimum margin in cents')}>
          {number(criterion.minimumMarginCents)}
        </DetailField>
      )}
    </dl>
  )
}

function Evidence({ evidence }: { evidence: CouncilEvidence }) {
  const { observation, criterion, meetsMinimum, marginCents } = evidence

  return (
    <div className="grid gap-2">
      <CriterionSummary criterion={criterion} />
      <dl className="grid gap-2">
        {evidence.status === 'pending' && (
          <DetailField label={t('Evidence')}>{t('Waiting for evidence')}</DetailField>
        )}
        {observation && 'reason' in observation && (
          <DetailField label={t('Could not verify')}>
            {evidenceMissing(observation.reason)}
          </DetailField>
        )}
        {observation && 'value' in observation && (
          <DetailField label={t('Reported reading')}>{number(observation.value)}</DetailField>
        )}
        {observation && 'units' in observation && (
          <>
            <DetailField label={t('Units sold')}>{number(observation.units)}</DetailField>
            <DetailField label={t('Revenue per unit in cents')}>
              {number(observation.unitRevenueCents)}
            </DetailField>
            <DetailField label={t('Cost per unit in cents')}>
              {number(observation.unitCostCents)}
            </DetailField>
          </>
        )}
        {marginCents !== undefined && (
          <DetailField label={t('Calculated margin in cents')}>{number(marginCents)}</DetailField>
        )}
        {meetsMinimum !== undefined && (
          <DetailField label={t('Criterion')}>
            {meetsMinimum ? t('Criterion met') : t('Criterion not met')}
          </DetailField>
        )}
      </dl>
      {observation && !('reason' in observation) && (
        <p className="text-[12px] text-secondary">
          {t('The source and values were supplied by you.')}
        </p>
      )}
    </div>
  )
}

function Opinion({
  label,
  opinion,
  reply,
}: {
  label: string
  opinion: CouncilOpinion
  reply?: CouncilReply
}) {
  return (
    <section className="grid gap-2">
      <h4 className="font-semibold">{label}</h4>
      <dl className="grid gap-2">
        <DetailField label={t('Proposal')}>{opinion.proposal}</DetailField>
        <DetailField label={t('Best alternative')}>{opinion.alternative}</DetailField>
        <DetailField label={t('Assumption')}>{opinion.assumption}</DetailField>
        <DetailField label={t('Test to try')}>{opinion.test}</DetailField>
        {reply && (
          <DetailField
            label={reply.position === 'changed' ? t('Changed position') : t('Kept position')}
          >
            {reply.reason}
          </DetailField>
        )}
      </dl>
    </section>
  )
}

export function CouncilDetails({ request }: { request: CouncilRequest }) {
  return (
    <CouncilDisclosure label={t('View evidence')}>
      <CouncilDraftSummary draft={request} />
      <dl className="grid gap-2">
        <DetailField label={t('Agents')}>
          {request.participants.map(({ name, model }) => `${name} · ${model}`).join('\n')}
        </DetailField>
        {request.result && (
          <>
            <DetailField label={t('Decisive fact|council opinion')}>
              {request.result.decisiveFact}
            </DetailField>
            <DetailField label={t('Strongest objection')}>{request.result.objection}</DetailField>
            <DetailField label={t('What would change the choice?')}>
              {request.result.changeCondition}
            </DetailField>
          </>
        )}
        {request.critique && (
          <>
            <DetailField label={t('Shared blind spot')}>{request.critique.blindSpot}</DetailField>
            <DetailField label={t('Critique')}>{request.critique.objection}</DetailField>
          </>
        )}
        {request.missing.length > 0 && (
          <DetailField label={t('Missing analyses')}>
            {request.missing.map(councilStage).join(' · ')}
          </DetailField>
        )}
      </dl>
      <p className="text-[12px] text-secondary">
        {t(
          'The opinions and comparison interpret the facts you provided. Suggested tests have not been run.',
        )}
      </p>
      {request.evidence && <Evidence evidence={request.evidence} />}
      {request.opinions.a && (
        <Opinion
          label={councilStage('opinion_a')}
          opinion={request.opinions.a}
          reply={request.replies?.a}
        />
      )}
      {request.opinions.b && (
        <Opinion
          label={councilStage('opinion_b')}
          opinion={request.opinions.b}
          reply={request.replies?.b}
        />
      )}
    </CouncilDisclosure>
  )
}
