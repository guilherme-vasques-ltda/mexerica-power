// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../api'
import { CloudLogo } from '../components/CloudLogo'
import { t } from '../i18n'

import { BindOAuthDialog } from './BindOAuthDialog'

import type { BindOAuthDialogProps } from './BindOAuthDialog'

export function BindPlaudDialog(props: BindOAuthDialogProps) {
  return (
    <BindOAuthDialog
      {...props}
      name="Plaud"
      icon={<CloudLogo provider="plaud" size={26} />}
      description={t(
        'Authorize Nuphos to read your Plaud recordings so it can search them and work from their transcripts and summaries.',
      )}
      start={api.atlasStartPlaudOAuth}
      cancel={api.atlasCancelPlaudOAuth}
    />
  )
}
