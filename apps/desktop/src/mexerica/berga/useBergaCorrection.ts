// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { createElement } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { request } from './client'
import { CorrectionAction } from './CorrectionAction'
import { useBergaCapability } from './queries'

import type { CorrectionDestination, CorrectionOpenLink } from './CorrectionAction'
import type { Message, Tab } from '../../components/agent/panel/model'

export function useBergaCorrection(
  teamId: string | undefined,
  tab: Tab,
  openLink?: CorrectionOpenLink,
) {
  const user = useCurrentUser()
  const team = teamId ?? ''
  const eligible =
    !tab.foreign &&
    !tab.readOnly &&
    !tab.archived &&
    !tab.slackThread &&
    Boolean(tab.credentialSource?.sessionId && !tab.botTopicOf && user?.id)
  const enabled = useBergaCapability(eligible ? teamId : undefined, 'corrections')
  const key = queryKeys.bergaCorrection(team, user?.id ?? '', tab.sessionId)
  const destination = useQuery(
    {
      queryKey: key,
      queryFn: () =>
        request(team, { kind: 'correctionDestination', sessionId: tab.sessionId }) as Promise<
          CorrectionDestination | { available: false }
        >,
      enabled,
    },
    queryClient,
  )

  return (message: Message) => {
    const target = destination.data
    const metadata = message.metadata

    if (
      !enabled ||
      destination.isError ||
      !target?.available ||
      metadata?.source !== 'nuphos' ||
      metadata.sender.id !== user?.id ||
      metadata.sender.type !== 'user' ||
      metadata.sender.onBehalfOf ||
      metadata.unattested ||
      message.turnKind ||
      message.turnOrigin
    )
      return undefined
    const words = message.parts
      .flatMap((part) => (part.type === 'text' ? [part.text] : []))
      .filter(Boolean)

    if (!words.length) return undefined

    return createElement(CorrectionAction, {
      team,
      sessionId: tab.sessionId,
      messageId: message.id,
      words,
      target,
      openLink,
      onChange: () => queryClient.invalidateQueries({ queryKey: key }),
    })
  }
}
