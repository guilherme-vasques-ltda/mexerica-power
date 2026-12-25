// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Workflow as WorkflowIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindJiraDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Jira"
      accountName="Atlassian"
      icon={<UiIcon size={14} icon={WorkflowIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Authorize Nuphos to read and create issues in your Jira site so it can open, comment on, and transition tickets.',
      )}
      start={api.atlasStartJiraOAuth}
      cancel={api.atlasCancelJiraOAuth}
    />
  )
}
