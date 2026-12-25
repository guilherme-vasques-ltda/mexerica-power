// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ListChecks as ListChecksIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindTrelloDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Trello"
      icon={<UiIcon size={14} icon={ListChecksIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Connect Trello through Composio to read boards and lists and create, update, move or comment on cards. Access starts with the authorizing member only.',
      )}
      fallback={t(
        'Trello authorization did not complete. Try again or ask a team administrator to check the connection settings.',
      )}
      start={api.atlasStartTrelloOAuth}
      cancel={api.atlasCancelTrelloOAuth}
    />
  )
}
