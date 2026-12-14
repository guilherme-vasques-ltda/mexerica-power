// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { ruleKindLabel } from './autopilot-notices'

import type { AutopilotRule, AutopilotRuleDecision } from './contract'

function RuleCard({
  rule,
  ruleLabel,
  busy,
  memoryPaused,
  onDecision,
  onOpenSession,
}: {
  rule: AutopilotRule
  ruleLabel: string
  busy: boolean
  memoryPaused: boolean
  onDecision: (rule: AutopilotRule, decision: AutopilotRuleDecision) => void
  onOpenSession: (sessionId: string) => void
}) {
  const isSuggested = rule.status === 'suggested'

  return (
    <li className="flex flex-col gap-1.5 rounded-md border border-line-control/60 bg-surface p-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-medium text-primary">{rule.title}</p>
          <p className="text-secondary">{rule.instruction}</p>
        </div>
        <span className="shrink-0 rounded bg-surface-raised px-1.5 py-0.5 text-[11px] font-medium text-secondary">
          {ruleKindLabel(rule.kind)}
        </span>
      </div>
      {rule.evidence.length > 0 && (
        <div className="flex flex-col gap-1">
          {rule.evidence.map((quote, index) => (
            <div
              key={`${rule.id}-ev-${String(index)}`}
              className="flex items-start justify-between gap-2 rounded bg-surface-raised/80 px-2 py-1 text-[11.5px] text-secondary"
            >
              <span className="min-w-0 flex-1 italic">“{quote.text}”</span>
              <Button
                size="xs"
                variant="ghost"
                aria-label={
                  rule.evidence.length > 1
                    ? `${t('Open task')}: ${ruleLabel} (${String(index + 1)})`
                    : `${t('Open task')}: ${ruleLabel}`
                }
                onClick={() => onOpenSession(quote.sessionId)}
              >
                {t('Open task')}
              </Button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center justify-end gap-1.5 pt-0.5">
        {isSuggested ? (
          <>
            <Button
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => onDecision(rule, 'dismiss')}
            >
              {t('Dismiss')}
            </Button>
            <Button
              size="xs"
              variant="secondary"
              disabled={busy || memoryPaused}
              onClick={() => onDecision(rule, 'enable')}
            >
              {t('Enable')}
            </Button>
          </>
        ) : (
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => onDecision(rule, 'revoke')}
          >
            {t('Revoke')}
          </Button>
        )}
      </div>
    </li>
  )
}

export function AutopilotRuleSection({
  title,
  countText,
  rules,
  busy,
  memoryPaused,
  onDecision,
  onOpenSession,
}: {
  title: string
  countText?: string
  rules: AutopilotRule[]
  busy: boolean
  memoryPaused: boolean
  onDecision: (rule: AutopilotRule, decision: AutopilotRuleDecision) => void
  onOpenSession: (sessionId: string) => void
}) {
  if (rules.length === 0) return null

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-primary">{title}</p>
        {countText && <span className="tabular-nums text-secondary">{countText}</span>}
      </div>
      <ul className="flex flex-col gap-1.5">
        {rules.map((rule, index) => (
          <RuleCard
            key={rule.id}
            rule={rule}
            ruleLabel={`${title} ${String(index + 1)}, ${rule.title}`}
            busy={busy}
            memoryPaused={memoryPaused}
            onDecision={onDecision}
            onOpenSession={onOpenSession}
          />
        ))}
      </ul>
    </div>
  )
}
