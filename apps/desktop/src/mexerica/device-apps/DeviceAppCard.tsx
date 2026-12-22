import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { BERGA_NAME } from '../berga/name'
import { useBergaSession } from '../berga/shell'

import {
  appLabel,
  cardItemText,
  cardState,
  cardStateText,
  cardSummary,
  parseDeviceAppCard,
} from './model'
import { cardDateWarnings, dateWarningText } from './dateWarnings'
import { operationLabel } from './operations'
import { useDecideDeviceAppCard } from './state'

import type { DeviceAppCardView, DeviceAppCardPart as Part } from './model'

function Card({
  card,
  part,
  bot,
  now,
  canReply,
}: {
  card: DeviceAppCardView
  part: Part
  bot: string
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

  return (
    <div
      role="group"
      aria-label={cardSummary(card, bot)}
      data-testid="device-app-card"
      className="my-2 max-w-[520px] rounded-lg border border-line-control bg-surface-sunken p-3"
    >
      <p className="text-[13px] font-medium text-main">
        {t('A Bot asks to use an app on your device')}
      </p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        <dt className="text-tertiary">{t('Bot|deviceApps')}</dt>
        <dd className="text-main">{bot}</dd>
        <dt className="text-tertiary">{t('App|deviceApps')}</dt>
        <dd className="text-main">{appLabel(card.app)}</dd>
        <dt className="text-tertiary">{t('Device|deviceApps')}</dt>
        <dd className="text-main">{card.device}</dd>
        <dt className="text-tertiary">{t('Action|deviceApps')}</dt>
        <dd className="text-main">{operationLabel(card.operation)}</dd>
        {item ? (
          <>
            <dt className="text-tertiary">{t('Item|deviceApps')}</dt>
            <dd className="break-words text-main">{item}</dd>
          </>
        ) : null}
      </dl>
      {warnings.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-1.5 text-[12px] text-main">
              <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
              {dateWarningText(warning)}
            </li>
          ))}
        </ul>
      ) : null}
      {state === 'open' ? (
        <div className="mt-3 flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={!canReply || decide.isPending}
            onClick={() => decide.mutate('approve')}
          >
            {t('Approve once')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!canReply || decide.isPending}
            onClick={() => decide.mutate('reject')}
          >
            {t('Decline')}
          </Button>
        </div>
      ) : null}
      <p className="mt-2 text-[11.5px] text-tertiary" aria-live="polite">
        {cardStateText(state)}
      </p>
    </div>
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

  return <Card card={card} part={part} bot={bot} now={now} canReply={canReply} />
}
