// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BugOff as BugOffIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindSentryDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Sentry"
      icon={<UiIcon size={14} icon={BugOffIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Authorize Nuphos to read issues, events, and releases from your Sentry account so it can investigate errors. Read-only — it cannot resolve or change issues.',
      )}
      start={api.atlasStartSentryOAuth}
      cancel={api.atlasCancelSentryOAuth}
    />
  )
}
