// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'

import { useChatPlans } from './chatPlanRows'
import { visiblePlans } from './model'

import type { ChatPlansProps } from './chatPlanRows'

/** The legacy direct transcript has no timeline rows: settled plans stay collapsed at its end. */
export function ChatPluginPlans(props: ChatPlansProps) {
  const { plans, pending } = useChatPlans(props)
  const [history, setHistory] = useState(false)

  return pending(
    visiblePlans(plans, history),
    plans.length > visiblePlans(plans, false).length && (
      <button className="plugin-button" onClick={() => setHistory(!history)}>
        {history ? t('Hide older plans') : t('Show older plans')}
      </button>
    ),
  )
}

/** The legacy direct transcript is eligible only when its listed row is an owned Bot. */
export function DirectBotPluginPlans(props: {
  teamId: string
  sessionId: string
  visible: boolean
  responseRevision: string
}) {
  const row = useAgentSessions(props.teamId).data?.find(
    (item) => item.sessionId === props.sessionId,
  )

  return row?.isOwner && isBotRow(row) ? (
    <ChatPluginPlans {...props} botId={props.sessionId} />
  ) : null
}
