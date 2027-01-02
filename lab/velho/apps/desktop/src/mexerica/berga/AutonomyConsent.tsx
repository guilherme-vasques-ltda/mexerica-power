import { t } from '../../i18n'

import { readLabel, shortTime } from './labels'

import type { Autonomy, AutonomyDecision, AutonomyRule } from './contract'

export function Scope({ rule }: { rule: AutonomyRule }) {
  return (
    <div className="space-y-1 rounded-lg bg-surface-sunken p-2 text-primary [overflow-wrap:anywhere]">
      <p>
        {t('From')} <bdi className="font-semibold">{rule.origin}</bdi>
      </p>
      {rule.kind === 'handoff' ? (
        <>
          <p>
            {t('To')} <bdi className="font-semibold">{rule.target}</bdi>
          </p>
          {rule.title && rule.prompt && (
            <>
              <p className="text-xs text-secondary">{t('Title')}</p>
              <p dir="auto" className="select-text whitespace-pre-wrap">
                {rule.title}
              </p>
              <p className="text-xs text-secondary">{t('Instructions')}</p>
              <p dir="auto" className="select-text whitespace-pre-wrap">
                {rule.prompt}
              </p>
            </>
          )}
        </>
      ) : (
        <p>{readLabel(rule)}</p>
      )}
    </div>
  )
}

export function Consent({
  rule,
  decision,
  autonomy,
}: {
  rule: AutonomyRule
  decision: AutonomyDecision
  autonomy: Autonomy
}) {
  return (
    <div className="max-h-[55vh] space-y-3 overflow-y-auto" tabIndex={0}>
      {decision === 'enable' ? (
        <>
          <p>
            {rule.kind === 'handoff'
              ? t(
                  'Only this exact title and these instructions, between these Bots in the same private conversation.',
                )
              : t(
                  'Only this internal lookup, without parameters, in the same private conversation.',
                )}
          </p>
          <p className="font-medium text-primary">
            {t(
              'Up to {uses} uses or {days} days, whichever comes first. You can revoke this here at any time.',
              { uses: autonomy.maxUses, days: autonomy.days },
            )}
          </p>
          <p>{t('This does not authorize other tools or grant external access.')}</p>
          {rule.approvedAt.length > 0 && (
            <details>
              <summary className="cursor-pointer">{t('Only your manual approvals count')}</summary>
              <p className="tabular-nums">
                {rule.approvedAt.map((at) => shortTime(at)).join(' · ')}
              </p>
            </details>
          )}
        </>
      ) : (
        <p>
          {t(
            'I’ll ask each time and only suggest this again after five new manual approvals in a row.',
          )}
        </p>
      )}
      <Scope rule={rule} />
    </div>
  )
}
