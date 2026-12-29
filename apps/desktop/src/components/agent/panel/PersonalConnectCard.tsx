import { useContext, useEffect } from 'react'

import {
  connectPersonalCredential,
  PERSONAL_CREDENTIALS_CHANGED,
} from '../../../views/settings/personalCredentials'

import { AgentReason } from '../../../mexerica/pocket/AgentReason'
import { PocketCard } from '../../../mexerica/pocket/PocketCard'

import { WhyNotOpen } from './ChoiceCard'
import { CardConversationContext, ConnectCardContext } from './connectCardContext'
import { personalConnectStatus } from './connectCardModel'
import { connectTitle } from './connectCardItems'
import { ConnectRow } from './ConnectCardRows'
import { setPersonalOnly } from './personalIdentity'

import type { ConnectRowStatus } from './connectCardModel'
import type { CardAnswerState } from './replyTarget'
import type { PersonalCredentialProvider } from '../../../types'

/**
 * The Connect card of a question naming the member's own credentials: only
 * selecting one in this conversation answers it, never a team binding. One not
 * connected yet signs in here first; once the sign-in lands, the options reload
 * and it is ready to use.
 */
export function PersonalConnectCard({
  toolCallId,
  teamId,
  providers,
  reason,
  state,
}: {
  toolCallId: string
  teamId?: string
  providers: PersonalCredentialProvider[]
  reason: string
  /** Whether the viewer may act on this question now, and if not, why. */
  state: CardAnswerState
}) {
  const name = useContext(CardConversationContext)?.name
  const credentials = useContext(ConnectCardContext)?.credentials
  const interactive = Boolean(credentials && teamId) && state === 'open'
  const reload = credentials?.onOpen

  // A Bot chat or Inbox card has no picker to reload its options, so the sign-in does.
  useEffect(() => {
    if (!reload) return
    window.addEventListener(PERSONAL_CREDENTIALS_CHANGED, reload)

    return () => window.removeEventListener(PERSONAL_CREDENTIALS_CHANGED, reload)
  }, [reload])
  const statusOf = (provider: PersonalCredentialProvider): ConnectRowStatus =>
    credentials
      ? personalConnectStatus(provider, credentials.value, credentials.options.personalCredentials)
      : 'idle'

  return (
    <PocketCard
      data-tool-call-id={toolCallId}
      data-decision-question={reason || undefined}
      title={connectTitle(providers, name)}
      why={reason && <AgentReason text={reason} />}
    >
      <ul className="flex flex-col divide-y divide-line-control/60">
        {providers.map((provider) => {
          const status = statusOf(provider)

          return (
            <ConnectRow
              key={provider}
              provider={provider}
              status={status}
              interactive={interactive}
              onConnect={() => void connectPersonalCredential(provider, teamId)}
              onUse={() =>
                credentials?.onChange(setPersonalOnly(credentials.value, provider, true))
              }
            />
          )
        })}
      </ul>
      {/* What it connected is its answer, so only a card that connected nothing says why. */}
      {!providers.some((provider) => statusOf(provider) === 'connected') && (
        <WhyNotOpen state={state} className="mt-3" />
      )}
    </PocketCard>
  )
}
