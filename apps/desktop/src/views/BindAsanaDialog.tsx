// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ListChecks as ListChecksIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindAsanaDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Asana"
      icon={<UiIcon size={14} icon={ListChecksIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Authorize Nuphos to read and create tasks in your Asana account so it can open, comment on, and complete them.',
      )}
      start={api.atlasStartAsanaOAuth}
      cancel={api.atlasCancelAsanaOAuth}
    />
  )
}
