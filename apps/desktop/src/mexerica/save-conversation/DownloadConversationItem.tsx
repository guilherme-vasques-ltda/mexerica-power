import { Download } from 'lucide-react'

import { MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'

import { download } from './download'

/** In the conversation's own menu. */
export function DownloadConversationItem(props: { teamId: string; sessionId: string }) {
  return (
    <MenuItem
      icon={<Download className="h-3.5 w-3.5" />}
      onClick={() => download(props.teamId, props.sessionId)}
    >
      {t('Download conversation')}
    </MenuItem>
  )
}
