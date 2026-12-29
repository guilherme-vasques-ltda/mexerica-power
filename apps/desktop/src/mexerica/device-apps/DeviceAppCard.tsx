import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ApprovalCard } from '../approvals/ApprovalCard'
import { BERGA_NAME } from '../berga/name'
import { useBergaSession } from '../berga/shell'
import { PocketFacts } from '../pocket/PocketFacts'
import { PocketLine } from '../pocket/PocketLine'

import { cardDateWarnings, dateWarningText } from './dateWarnings'
import {
  appLabel,
  cardItemText,
  cardState,
  cardStateText,
  cardSummary,
  parseDeviceAppCard,
} from './model'
import { operationLabel } from './operations'
import { useDecideDeviceAppCard } from './state'

import type { DeviceAppCardView, DeviceAppCardPart as Part } from './model'

function Card({
  card,
  part,
  bot,
  agentId,
  now,
  canReply,
}: {
  card: DeviceAppCardView
  part: Part
  bot: string
  agentId: string | undefined
  now: number
  canReply: boolean
}) {
  const decide = useDecideDeviceAppCard(card.cardId)
  const answered = decide.isSuccess ? decide.variables : undefined
  const state = answered
    ? answered === 'approve'
      ? 'approved'
      : 'declined'
    : cardState(part, card, now)
  const item = cardItemText(card.item)
  const warnings = state === 'open' ? cardDateWarnings(part.input) : []

  const action = operationLabel(card.operation)

  if (state !== 'open')
    return (
      <PocketLine
        end={state === 'approved' ? 'done' : state === 'declined' ? 'refused' : 'over'}
        aria-label={cardSummary(card, bot)}
        aria-live="polite"
        data-testid="device-app-card"
      >
        <span className="text-main">{action}</span> · {cardStateText(state)}
      </PocketLine>
    )

  return (
    <ApprovalCard
      className="my-2"
      data-testid="device-app-card"
      agentId={agentId}
      name={bot}
      action={action}
      disabled={!canReply || decide.isPending}
      onAllow={() => decide.mutate('approve')}
      onDeny={() => decide.mutate('reject')}
    >
      <div className="text-[13px]">
        <PocketFacts
          facts={[
            [t('App|deviceApps'), appLabel(card.app)],
            [t('Device|deviceApps'), card.device],
            ...(item ? [[t('Item|deviceApps'), item] as const] : []),
          ]}
        />
      </div>
      {warnings.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-1.5 text-[12.5px] text-main">
              <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
              {dateWarningText(warning)}
            </li>
          ))}
        </ul>
      ) : null}
    </ApprovalCard>
  )
}

/** A device app card in the bot's private chat: who, which app, where and what, never the data. */
export function DeviceAppToolPart({
  part,
  teamId,
  sessionId,
  now,
  canReply,
}: {
  part: Part
  teamId: string | undefined
  sessionId: string | undefined
  now: number
  canReply: boolean
}) {
  const rows = useQuery(
    { ...agentSessionsQuery(teamId ?? ''), enabled: Boolean(teamId) },
    queryClient,
  ).data
  const berga = useBergaSession(teamId ?? '', useCurrentUser()?.id ?? '')
  const card = parseDeviceAppCard(part.input)

  if (!card) return null
  const bot =
    rows?.find((row) => row.sessionId === sessionId)?.title ||
    (sessionId && sessionId === berga ? BERGA_NAME : t('This Bot'))

  return (
    <Card card={card} part={part} bot={bot} agentId={sessionId} now={now} canReply={canReply} />
  )
}
