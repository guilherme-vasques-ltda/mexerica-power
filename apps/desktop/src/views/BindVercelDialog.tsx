// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Triangle as TriangleIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindVercelDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Vercel"
      icon={<UiIcon size={14} icon={TriangleIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Connect Vercel through Composio with Vercel OAuth to read projects, deployments, logs and domains. The connection is read-only. Access starts with the authorizing member only.',
      )}
      fallback={t(
        'Vercel authorization did not complete. Try again or ask a team administrator to check the connection settings.',
      )}
      start={api.atlasStartVercelOAuth}
      cancel={api.atlasCancelVercelOAuth}
    />
  )
}
