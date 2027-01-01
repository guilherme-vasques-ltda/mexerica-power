// Hands a send to this device's outbox instead of the network (MEP-725). The main process keeps it
// on disk and delivers it by itself, so it does not depend on this window staying open.
import { pageAccess } from '../../../shared/mexerica/page-access.ts'
import { toUiMessages } from '../../components/agent/panel/toUiMessages.ts'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { queryClient } from '../../lib/query/client.ts'
import { takesOfflineSends } from '../queue/queue-first.ts'

import type {
  OutboxItem,
  OutboxMessage,
  OutboxReply,
  OutboxRequest,
} from '../../../shared/mexerica/offline-outbox.ts'
import type { Message, Tab } from '../../components/agent/panel/model.ts'

export const OUTBOX_KEY = 'offline-draft'

export const hasOutbox = () =>
  typeof window !== 'undefined' && typeof window.api?.mexericaOfflineOutbox === 'function'

export const refreshOutbox = () => queryClient.invalidateQueries({ queryKey: [OUTBOX_KEY] })

/** Whether this device may keep the tab's messages for later: its person's own, already stored. */
export const keepsTurns = (tab: Tab) =>
  Boolean(tab.agentRuntime && !tab.unsaved && !tab.foreign && !tab.slackThread)

type Target = {
  userId: string | undefined
  teamId: string | null | undefined
  sessionId: string
  /** This message starts its conversation. */
  first: boolean
  hasFiles: boolean
}

/** An older server only ever got a typed message, in a conversation it already had. */
export const canKeep = ({ userId, teamId, first, hasFiles }: Target) =>
  Boolean(userId && teamId) && hasOutbox() && (takesOfflineSends() || (!first && !hasFiles))

function waitingHere({ sessionId }: Target) {
  return queryClient
    .getQueriesData<OutboxReply>({ queryKey: [OUTBOX_KEY] })
    .some(([, reply]) =>
      reply?.items.some(
        (item: OutboxItem) => item.sessionId === sessionId && item.state !== 'failed',
      ),
    )
}

/** With no connection, turned away from the page's address, or behind a message of the same conversation that still waits for it. */
export const keepsNow = (target: Target) =>
  canKeep(target) && (!navigator.onLine || pageAccess.ended() || waitingHere(target))

/** False, with a notice, when the message could not be written down: its draft must stay. */
export async function keepSend(
  { userId, teamId, sessionId, first }: Target,
  message: Message,
  filePaths: string[],
  request: OutboxRequest,
): Promise<boolean> {
  try {
    const scope = await window.api.mexericaAttachmentScope(userId!)

    await window.api.mexericaOfflineOutbox(
      { userId: userId!, teamId: teamId!, sessionId },
      {
        type: 'enqueue',
        send: { message: toUiMessages([message])[0] as OutboxMessage, request, filePaths, first },
      },
      scope,
    )
    void refreshOutbox()

    return true
  } catch {
    toast.error(t('Message not sent'))

    return false
  }
}
