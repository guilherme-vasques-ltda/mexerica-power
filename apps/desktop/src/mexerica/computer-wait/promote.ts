// MEP-796: an ordinary queued message whose computer went offline, held up to 24 hours instead,
// in the place it already has. Only its sender asks; the server checks it is still theirs.
import { t } from '../../i18n'
import { toast } from '../../components/ui/toast'

import { localDeadline } from './contract'

import type { QueuedMessage, Tab } from '../../components/agent/panel/model'
import type { Dispatch, SetStateAction } from 'react'

export async function promoteQueued(
  setTabs: Dispatch<SetStateAction<Tab[]>>,
  tab: Pick<Tab, 'id' | 'sessionId' | 'runtimeId' | 'runtimeLabel'>,
  teamId: string | undefined,
  item: QueuedMessage,
) {
  const patch = (next: (item: QueuedMessage) => QueuedMessage) =>
    setTabs((tabs) =>
      tabs.map((t) =>
        t.id === tab.id
          ? { ...t, queued: t.queued?.map((q) => (q.id === item.id ? next(q) : q)) }
          : t,
      ),
    )

  patch((q) => ({ ...q, promotingComputerWait: true }))
  try {
    // The same intent on a retry answers the same hold.
    const held = await window.api.mexericaPromoteQueuedMessage(
      tab.sessionId,
      item.id,
      `promote-${item.id}`,
      teamId,
      tab.runtimeId ?? undefined,
    )
    const { promotingComputerWait: _p, offlineSince: _o, ...rest } = item

    patch(() => ({
      ...rest,
      computerWait: {
        waitId: held.waitId,
        expiresAt: new Date(localDeadline(held.expiresAt, held.serverNow)).toISOString(),
        serverExpiresAt: held.expiresAt,
        ...(tab.runtimeLabel ? { runtimeLabel: tab.runtimeLabel } : {}),
      },
    }))
  } catch (error) {
    patch(({ promotingComputerWait: _p, ...q }) => q)
    toast.apiError(t('Could not hold the message'), error)
  }
}
