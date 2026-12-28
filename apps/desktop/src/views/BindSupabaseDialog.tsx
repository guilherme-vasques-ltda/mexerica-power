// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Database as DatabaseIcon } from 'lucide-react'

import { api } from '../api'
import { UiIcon } from '../components/ui/ui-icon'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindSupabaseDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Supabase"
      icon={<UiIcon size={14} icon={DatabaseIcon} className="w-[22px] h-[22px] text-main" />}
      description={t(
        'Connect Supabase through Composio to read projects, table schemas, logs and advisors, and run read-only SQL. The connection is read-only. Access starts with the authorizing member only.',
      )}
      fallback={t(
        'Supabase authorization did not complete. Try again or ask a team administrator to check the connection settings.',
      )}
      start={api.atlasStartSupabaseOAuth}
      cancel={api.atlasCancelSupabaseOAuth}
    />
  )
}
