// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { t } from '../../i18n/index.ts'
import { agentAvatarPick } from '../../lib/agentAvatarChoices.ts'
import { archiveChat } from '../../lib/archiveChat'
import { offerArchiveUndo } from '../../lib/archiveUndo'
import { announceChatArchived } from '../../lib/chatArchiveEvents'
import { useConversationArchiveGate } from '../../mexerica/conversation-lifecycle/queries'
import { toast } from '../ui/toast'

type ArchiveTarget = { sessionId: string; teamId: string; title: string }

/** Archives the open session with the history page's Undo receipt. */
export function useArchiveSession({ sessionId, teamId, title }: ArchiveTarget) {
  const [archiving, setArchiving] = useState(false)

  async function archiveNow(id: string) {
    if (archiving) return
    setArchiving(true)
    try {
      const { botSessionId } = await archiveChat(id, teamId)

      announceChatArchived({ sessionId: id, teamId })
      offerArchiveUndo({ sessionId: id, teamId, title, ...(botSessionId ? { noun: 'bot' } : {}) })
    } catch (err) {
      toast.apiError(
        agentAvatarPick(id) ? t('Could not archive Bot') : t('Could not archive task'),
        err,
        { fallback: t('Check your connection and try again.') },
      )
    } finally {
      setArchiving(false)
    }
  }
  const gate = useConversationArchiveGate(teamId, archiveNow)

  return {
    archiving,
    archive: () => gate.requestArchive(sessionId),
    dialog: gate.dialog,
  }
}
