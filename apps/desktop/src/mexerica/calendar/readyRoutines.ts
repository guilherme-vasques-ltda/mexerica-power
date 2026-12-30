import finance from '../../../shared/mexerica/bot-templates/financas-e-cobranca.json' with { type: 'json' }
import { t } from '../../i18n'

import type { CreateAgentTriggerInput } from '../../api/agent-trigger-types'
import type { AgentConversation } from '../../api/agent-types'

type RoutineKey = NonNullable<CreateAgentTriggerInput['calendarRoutine']>
export type ReadyRoutine = {
  key: RoutineKey
  name: string
  instructions: string
  expression: string
  zone: string
}

const texts = {
  'vencimentos-do-dia': () => ({
    name: t('Payments due today'),
    instructions: t(
      'List bills and receivables due today or overdue, with the amount and customer or supplier. Suggest a draft message for each overdue payment. Only read and draft. Do not write, send, or publish anything.',
    ),
  }),
  'resumo-da-semana': () => ({
    name: t('Weekly cash summary'),
    instructions: t(
      'Summarize last week’s cash flow and forecast this week’s incoming, outgoing, and due payments. Say where each number came from and what is missing. Only read and draft. Do not write, send, or publish anything.',
    ),
  }),
}

function isRoutineKey(key: string): key is RoutineKey {
  return key === 'vencimentos-do-dia' || key === 'resumo-da-semana'
}

export function readyRoutines(): ReadyRoutine[] {
  return finance.bots.flatMap((bot) =>
    bot.schedules.flatMap(({ key, schedule, timeZone }) =>
      isRoutineKey(key) && schedule.kind === 'cron'
        ? [{ key, ...texts[key](), expression: schedule.expression, zone: timeZone }]
        : [],
    ),
  )
}

export type RoutineConversation = Pick<AgentConversation, 'sessionId' | 'title'> &
  Partial<
    Pick<
      AgentConversation,
      'isOwner' | 'teamId' | 'kind' | 'external' | 'group' | 'archivedAt' | 'parentSessionId'
    >
  >

export const routineConversations = (conversations: RoutineConversation[], teamId: string) =>
  conversations.filter(
    (row) =>
      row.isOwner &&
      row.teamId === teamId &&
      !row.kind &&
      !row.external &&
      !row.group &&
      !row.archivedAt &&
      !row.parentSessionId,
  )
