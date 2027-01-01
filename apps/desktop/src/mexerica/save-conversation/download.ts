import { Download } from 'lucide-react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { downloadConversation } from './downloadConversation'

import type { ContextMenuItem } from '../../components/ContextMenu'

export function download(teamId: string, sessionId: string) {
  downloadConversation(teamId, sessionId).then(
    (saved) => saved && toast.success(t('Conversation saved')),
    (error: unknown) =>
      toast.apiError(t('Could not download the conversation'), error, {
        fallback: t('Check your connection and try again.'),
      }),
  )
}

/** In its row's menu in the sidebar, the only menu a chat has. */
export const downloadConversationItem = (teamId: string, sessionId: string): ContextMenuItem => ({
  key: 'download-conversation',
  label: t('Download conversation'),
  icon: Download,
  onSelect: () => download(teamId, sessionId),
})
