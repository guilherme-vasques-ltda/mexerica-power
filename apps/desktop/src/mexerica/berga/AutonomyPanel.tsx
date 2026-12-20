import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'

import { AutonomyIntro, BotFace } from './AutonomyIntro'
import { answerAutonomy, BergaError } from './client'
import { decisionTitle, readLabel, ruleStatus, shortTime, suggestion } from './labels'
import { bergaKeys } from './queries'

import type { Faces } from './AutonomyIntro'
import type { Autonomy, AutonomyDecision, AutonomyRule } from './contract'

type Props = {
  autonomy: Autonomy
  teamId: string
  userId: string
  onOpenSession: (sessionId: string) => void
}

const what = (rule: AutonomyRule) =>
  rule.kind === 'read' ? readLabel(rule) : (rule.title ?? t('Handoff between Bots'))

function Scope({ rule }: { rule: AutonomyRule }) {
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

function Consent({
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

function Usage({ rule, maxUses }: { rule: AutonomyRule; maxUses: number }) {
  const expiry = shortTime(rule.expiresAt)
  const last = shortTime(rule.lastUsedAt)
  const fallback = rule.uses ? t('Unknown') : t('Never')

  return (
    <div className="text-xs tabular-nums text-secondary">
      <p>
        {t('{used} of {limit} uses', { used: rule.uses, limit: maxUses })}
        {expiry && ` · ${t('Expires')} ${expiry}`}
      </p>
      <p>
        {t('Last used')} · {last || fallback}
      </p>
    </div>
  )
}

function RuleCard({
  rule,
  teamId,
  autonomy,
  userId,
  onOpenSession,
  faces,
}: Props & { rule: AutonomyRule; faces: Faces }) {
  const [decision, setDecision] = useState<AutonomyDecision | null>(null)
  const suggested = rule.status === 'suggested'
  const active = rule.status === 'active'
  const answer = useMutation(
    {
      mutationFn: (choice: AutonomyDecision) => answerAutonomy(teamId, rule, choice),
      // A consent must never be queued for a later connection.
      networkMode: 'always',
      onError: (error) => {
        if (error instanceof BergaError && error.status === 409)
          toast.info(t('This rule changed elsewhere'))
        else
          toast.error(
            t('Could not confirm your decision. Check the Control tower before trying again.'),
          )
      },
      onSettled: async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) }),
          queryClient.invalidateQueries({ queryKey: bergaKeys.brief(teamId, userId) }),
        ])
      },
    },
    queryClient,
  )

  return (
    <li className="space-y-2 rounded-lg border border-line-control/70 bg-surface-raised p-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-semibold text-primary [overflow-wrap:anywhere]">
        <BotFace bot={faces?.find((row) => row.sessionId === rule.originSessionId)} />
        <bdi>{rule.origin}</bdi>
        {rule.kind === 'handoff' && (
          <>
            <ArrowRight aria-hidden className="size-3.5 text-secondary" />
            <BotFace bot={faces?.find((row) => isBotRow(row) && row.title === rule.target)} />
            <bdi>{rule.target}</bdi>
          </>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-xs font-medium text-secondary">
          {(suggested || active) && (
            <StatusDot tone={active ? 'running' : 'unread'} label={ruleStatus(rule.status)} />
          )}
          {ruleStatus(rule.status)}
        </span>
      </div>
      <p className="line-clamp-2 [overflow-wrap:anywhere]">
        <span className="text-secondary">{t('What it approves')}: </span>
        <span className="text-primary">{what(rule)}</span>
      </p>
      {suggested ? (
        <p className="leading-snug text-primary">{suggestion(rule)}</p>
      ) : (
        <Usage rule={rule} maxUses={autonomy.maxUses} />
      )}
      {active && rule.kind === 'handoff' && rule.prompt && (
        <details>
          <summary className="cursor-pointer text-xs text-secondary">{t('Details')}</summary>
          <Scope rule={rule} />
        </details>
      )}
      <div className="flex flex-wrap gap-1.5">
        {suggested && (
          <>
            <Button size="xs" disabled={answer.isPending} onClick={() => setDecision('enable')}>
              {t('Review')}
            </Button>
            <Button
              size="xs"
              variant="secondary"
              disabled={answer.isPending}
              onClick={() => setDecision('dismiss')}
            >
              {t('Dismiss')}
            </Button>
          </>
        )}
        {active && (
          <Button
            size="xs"
            variant="secondary"
            disabled={answer.isPending}
            onClick={() => setDecision('revoke')}
          >
            {t('Turn off')}
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={() => onOpenSession(rule.originSessionId)}>
          {t('Open origin conversation')}
        </Button>
      </div>
      {decision && (
        <AppAlertDialog
          open
          title={decisionTitle(decision)}
          description={<Consent rule={rule} decision={decision} autonomy={autonomy} />}
          confirmLabel={decision === 'enable' ? t('Allow automatically') : t('Confirm')}
          icon={<ShieldCheck aria-hidden className="size-4" />}
          onConfirm={() =>
            answer.mutateAsync(decision).catch(() => {
              /* onError already explained the failed decision. */
            })
          }
          onClose={() => setDecision(null)}
        />
      )}
    </li>
  )
}

export function AutonomyPanel(props: Props) {
  const { rules, maxUses, days } = props.autonomy
  const faces = useQuery(agentSessionsQuery(props.teamId), queryClient).data
  const suggestions = rules.filter((rule) => rule.status === 'suggested')
  const active = rules.filter((rule) => rule.status === 'active')
  const history = rules.filter((rule) => rule.status !== 'suggested' && rule.status !== 'active')
  // A refresh that replaces the reviewed revision also closes its confirmation.
  const card = (rule: AutonomyRule) => (
    <RuleCard
      key={`${rule.id}:${String(rule.revision)}:${rule.status}`}
      rule={rule}
      faces={faces}
      {...props}
    />
  )

  return (
    <section aria-label={t('Automatic approvals')} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="text-[13px] font-semibold text-primary">{t('Automatic approvals')}</h2>
        {rules.length > 0 && (
          <span className="text-xs tabular-nums text-secondary">
            {t('{active} of {total} active', { active: active.length, total: rules.length })}
          </span>
        )}
      </div>
      <AutonomyIntro empty={rules.length === 0} uses={maxUses} days={days} />
      {(suggestions.length > 0 || active.length > 0) && (
        <ul className="flex flex-col gap-2">{[...suggestions, ...active].map(card)}</ul>
      )}
      {history.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-secondary">
            {t('History')} · {history.length}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">{history.map(card)}</ul>
        </details>
      )}
    </section>
  )
}
