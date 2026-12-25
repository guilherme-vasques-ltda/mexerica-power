// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Frame as FrameIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindFigmaDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Figma"
      icon={<UiIcon size={14} icon={FrameIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Connect Figma through Composio to read design files, rendered frames and comments, and to write in comment threads. It cannot change the designs themselves. Access starts with the authorizing member only.',
      )}
      fallback={t(
        'Figma authorization did not complete. Try again or ask a team administrator to check the connection settings.',
      )}
      start={api.atlasStartFigmaOAuth}
      cancel={api.atlasCancelFigmaOAuth}
    />
  )
}
