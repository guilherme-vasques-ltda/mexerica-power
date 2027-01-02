import { useMutation, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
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

import { autonomyByBot, botsWithoutRecord } from './autonomy-groups'
import { ruleChangedAt, ruleReason } from './autonomy-labels'
import { Consent, Scope } from './AutonomyConsent'
import { AutonomyIntro, BotFace } from './AutonomyIntro'
import { AutonomyLearningList, AutonomyNoRecord } from './AutonomyLearning'
import { answerAutonomy, BergaError } from './client'
import { decisionTitle, readLabel, ruleStatus, shortTime } from './labels'
import { bergaKeys } from './queries'

import type { AutonomyGroup } from './autonomy-groups'
import type { Faces } from './AutonomyIntro'
import type { Autonomy, AutonomyDecision, AutonomyRule, BergaBot } from './contract'

type Props = {
  autonomy: Autonomy
  bots: BergaBot[]
  teamId: string
  userId: string
  onOpenSession: (sessionId: string) => void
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
}: Omit<Props, 'bots'> & { rule: AutonomyRule; faces: Faces }) {
  const [decision, setDecision] = useState<AutonomyDecision | null>(null)
  const suggested = rule.status === 'suggested'
  const active = rule.status === 'active'
  const changed = ruleChangedAt(rule)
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
        {rule.kind === 'handoff' ? (
          <>
            <ArrowRight aria-hidden className="size-3.5 text-secondary rtl:rotate-180" />
            <span className="sr-only">{t('To')}</span>
            <BotFace bot={faces?.find((row) => isBotRow(row) && row.title === rule.target)} />
            <bdi>{rule.target}</bdi>
          </>
        ) : (
          readLabel(rule)
        )}
        <span className="ms-auto flex items-center gap-1.5 text-xs font-medium text-secondary">
          {(suggested || active) && (
            <StatusDot tone={active ? 'running' : 'unread'} label={ruleStatus(rule.status)} />
          )}
          {ruleStatus(rule.status)}
        </span>
      </div>
      {rule.kind === 'handoff' && (suggested || active) && (
        <p className="line-clamp-2 [overflow-wrap:anywhere]">
          <span className="text-secondary">{t('What it approves')}: </span>
          <span className="text-primary">{rule.title ?? t('Handoff between Bots')}</span>
        </p>
      )}
      <p className={clsx('leading-snug', suggested ? 'text-primary' : 'text-secondary')}>
        {ruleReason(rule, autonomy.maxUses)}
        {changed && <span className="whitespace-nowrap tabular-nums"> · {changed}</span>}
      </p>
      {!suggested && <Usage rule={rule} maxUses={autonomy.maxUses} />}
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

function BotGroup({
  group,
  faces,
  ...props
}: Omit<Props, 'bots'> & { group: AutonomyGroup; faces: Faces }) {
  const { botId, name, suggested, active, learning, ended } = group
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
    <section aria-label={name} className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-primary [overflow-wrap:anywhere]">
        <BotFace bot={faces?.find((row) => row.sessionId === botId)} />
        <bdi>{name}</bdi>
      </h3>
      {(suggested.length > 0 || active.length > 0) && (
        <ul className="flex flex-col gap-2">{[...suggested, ...active].map(card)}</ul>
      )}
      <AutonomyLearningList entries={learning} faces={faces} />
      {ended.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-secondary">
            {t('History')} · {ended.length}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">{ended.map(card)}</ul>
        </details>
      )}
    </section>
  )
}

export function AutonomyPanel({ bots, ...props }: Props) {
  const { autonomy } = props
  const { rules, maxUses, days } = autonomy
  const faces = useQuery(agentSessionsQuery(props.teamId), queryClient).data
  const active = rules.filter((rule) => rule.status === 'active')
  const groups = autonomyByBot(autonomy, bots)

  return (
    <section aria-label={t('Automatic approvals')} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h2 className="text-[13px] font-semibold text-primary">{t('Automatic approvals')}</h2>
          {rules.length > 0 && (
            <span className="text-xs tabular-nums text-secondary">
              {t('{active} of {total} active', { active: active.length, total: rules.length })}
            </span>
          )}
        </div>
        <AutonomyIntro empty={groups.length === 0} uses={maxUses} days={days} />
        {autonomy.learning && autonomy.learning.length > 0 && (
          <p className="text-[12.5px] text-secondary">
            {t(
              'Declining or changing one of the Bots starts the count again. The full request appears when I make the offer.',
            )}
          </p>
        )}
      </div>
      {groups.map((group) => (
        <BotGroup key={group.botId} group={group} faces={faces} {...props} />
      ))}
      <AutonomyNoRecord bots={botsWithoutRecord(autonomy, bots)} faces={faces} days={days} />
    </section>
  )
}
