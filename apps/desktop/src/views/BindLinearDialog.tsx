// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Workflow as WorkflowIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindLinearDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Linear"
      icon={<UiIcon size={14} icon={WorkflowIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Authorize Nuphos to read and create issues in your Linear workspace so it can open and close tickets.',
      )}
      start={api.atlasStartLinearOAuth}
      cancel={api.atlasCancelLinearOAuth}
    />
  )
}
