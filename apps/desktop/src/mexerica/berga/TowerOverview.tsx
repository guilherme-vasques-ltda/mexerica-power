import { useMutation } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { AutonomyPanel } from './AutonomyPanel'
import { AutopilotPanel } from './AutopilotPanel'
import { botPresence, isTeammateBot } from './bot-presence'
import { BriefPanel } from './BriefPanel'
import { answerProposal } from './client'
import { shortTime } from './labels'
import { RouteEditor } from './RouteEditor'

import type { Autonomy, BergaBot, BergaProposal } from './contract'
import type { ReactNode } from 'react'

type Props = {
  teamId: string
  userId: string
  autonomy?: Autonomy
  bots: BergaBot[]
  proposals: BergaProposal[]
  refresh: () => Promise<unknown>
  onOpenSession: (sessionId: string) => void
  onShowWork: (botId: string) => void
}

function Section({
  title,
  count,
  children,
  action,
}: {
  title: string
  count?: number
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-primary">
          {title}
          {count !== undefined && count > 0 && (
            <span className="ml-1.5 font-medium tabular-nums text-secondary">{count}</span>
          )}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function ProposalCard({
  proposal,
  teamId,
  refresh,
  onOpenSession,
}: {
  proposal: BergaProposal
  teamId: string
  refresh: () => Promise<unknown>
  onOpenSession: (sessionId: string) => void
}) {
  const [confirm, setConfirm] = useState(false)
  const handoff = proposal.kind === 'handoff'
  const origin = proposal.originSessionId
  const answer = useMutation(
    {
      mutationFn: (accept: boolean) => answerProposal(teamId, proposal.id, accept),
      onSuccess: async (result, accept) => {
        await refresh()
        if (!accept) return
        const sessionId = result.sessionId

        if (sessionId) {
          toast.success(handoff ? t('Handoff approved') : t('Bot created'), undefined, {
            action: { label: t('Open'), onClick: () => onOpenSession(sessionId) },
          })
        } else toast.success(handoff ? t('Handoff approved') : t('Bot created'))
      },
    },
    queryClient,
  )

  async function send(accept: boolean) {
    try {
      await answer.mutateAsync(accept)
    } catch (error) {
      toast.apiError(t('Could not answer the proposal'), error)
    }
  }

  return (
    <li className="rounded-lg border border-line-control/70 bg-surface-raised p-3 text-[12.5px]">
      <p className="text-[11px] font-medium uppercase tracking-wide text-tertiary">
        {handoff ? t('Handoff between Bots') : t('New specialist')}
      </p>
      <p className="mt-0.5 font-semibold text-primary">
        {handoff ? t('Pass to {name}', { name: proposal.name }) : proposal.name}
      </p>
      {proposal.role && <p className="mt-0.5 text-secondary">{proposal.role}</p>}
      <p className="mt-0.5 text-tertiary">{shortTime(proposal.createdAt)}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          size="xs"
          disabled={answer.isPending}
          onClick={() => (handoff ? void send(true) : setConfirm(true))}
        >
          {handoff ? t('Approve handoff') : t('Create without connections')}
        </Button>
        <Button
          size="xs"
          variant="secondary"
          disabled={answer.isPending}
          onClick={() => void send(false)}
        >
          {t('Not now')}
        </Button>
        {origin && (
          <Button size="xs" variant="ghost" onClick={() => onOpenSession(origin)}>
            {t('Open origin conversation')}
          </Button>
        )}
      </div>
      {!handoff && (
        <AppAlertDialog
          open={confirm}
          title={t('Create {name}?', { name: proposal.name })}
          description={t(
            'The Bot is created with no connections. You choose what it may reach later, in its settings.',
          )}
          confirmLabel={t('Create Bot')}
          icon={<UserPlus className="h-4 w-4" strokeWidth={2} aria-hidden />}
          onConfirm={() => send(true)}
          onClose={() => setConfirm(false)}
        />
      )}
    </li>
  )
}

function BotPlace({ bot, teammate }: { bot: BergaBot; teammate: boolean }) {
  if (teammate)
    return <p className="mt-1 text-tertiary">{t("A teammate's Bot, reached through a group")}</p>
  const computer = [bot.runtime, bot.provider, bot.model].filter(Boolean).join(' · ')

  return (
    <>
      {computer && (
        <p className="mt-1 text-secondary">
          {t('Computer')}: {computer}
        </p>
      )}
      {bot.rule && (
        <p className="mt-0.5 text-secondary">
          {t('Rule')}: {bot.rule}
        </p>
      )}
    </>
  )
}

function Capabilities({ capabilities }: { capabilities: string[] }) {
  if (!capabilities.length) return null

  return (
    <ul aria-label={t('Capabilities')} className="mt-2 flex flex-wrap gap-1">
      {capabilities.slice(0, 8).map((capability) => (
        <li
          key={capability}
          className="rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] text-secondary"
        >
          {capability}
        </li>
      ))}
    </ul>
  )
}

function BotCard({
  bot,
  teamId,
  userId,
  onShowWork,
  onOpenSession,
}: {
  bot: BergaBot
  teamId: string
  userId: string
  onShowWork: (botId: string) => void
  onOpenSession: (sessionId: string) => void
}) {
  const [routing, setRouting] = useState(false)
  const teammate = isTeammateBot(bot)
  const presence = botPresence(bot)

  return (
    <li className="rounded-lg border border-line-control/70 p-3 text-[12.5px]">
      <div className="flex items-center gap-2">
        <StatusDot tone={presence.tone} label={presence.label} />
        <p className="min-w-0 flex-1 truncate font-semibold text-primary">
          {bot.name || t('Untitled')}
        </p>
        <span className="shrink-0 text-secondary">{presence.label}</span>
      </div>
      {bot.summary && <p className="mt-1 text-secondary">{bot.summary}</p>}
      {bot.unavailable && <p className="mt-1 text-status-warning">{bot.unavailable}</p>}
      <BotPlace bot={bot} teammate={teammate} />
      <Capabilities capabilities={bot.capabilities} />
      <div className="mt-2 flex flex-wrap gap-2">
        {!teammate && bot.meetingJoin?.chat && (
          <Button size="xs" variant="secondary" onClick={() => onOpenSession(bot.botId)}>
            {t('Meetings')}: {t('Open chat')}
          </Button>
        )}
        <Button size="xs" variant="secondary" onClick={() => onShowWork(bot.botId)}>
          {t('Show its work')}
        </Button>
        {!teammate && (
          <Button
            size="xs"
            variant="ghost"
            aria-expanded={routing}
            onClick={() => setRouting(!routing)}
          >
            {t('Computer and rule')}
          </Button>
        )}
      </div>
      {routing && !teammate && <RouteEditor teamId={teamId} userId={userId} botId={bot.botId} />}
    </li>
  )
}

/** What sits beside the list when nothing is open: notices, proposals and the specialists. */
export function TowerOverview(props: Props) {
  return (
    <div className="flex flex-col gap-6">
      {props.autonomy && (
        <AutonomyPanel
          autonomy={props.autonomy}
          teamId={props.teamId}
          userId={props.userId}
          onOpenSession={props.onOpenSession}
        />
      )}
      <AutopilotPanel
        teamId={props.teamId}
        userId={props.userId}
        onOpenSession={props.onOpenSession}
      />
      <BriefPanel teamId={props.teamId} userId={props.userId} onOpenSession={props.onOpenSession} />
      {props.proposals.length > 0 && (
        <Section title={t('Proposals')} count={props.proposals.length}>
          <ul className="flex flex-col gap-2">
            {props.proposals.map((proposal) => (
              <ProposalCard
                key={proposal.id}
                proposal={proposal}
                teamId={props.teamId}
                refresh={props.refresh}
                onOpenSession={props.onOpenSession}
              />
            ))}
          </ul>
        </Section>
      )}
      <Section title={t('Specialists')} count={props.bots.length}>
        {props.bots.length ? (
          <ul className="flex flex-col gap-2">
            {props.bots.map((bot) => (
              <BotCard
                key={bot.botId}
                bot={bot}
                teamId={props.teamId}
                userId={props.userId}
                onShowWork={props.onShowWork}
                onOpenSession={props.onOpenSession}
              />
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px] text-secondary">
            {t(
              'No specialists yet. Tell Berga what you need: it suggests the first one and creates it only after you confirm.',
            )}
          </p>
        )}
      </Section>
    </div>
  )
}
