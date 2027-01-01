import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'

export function openInExternalBrowser(viewRef: RefObject<WebviewTag | null>) {
  const currentUrl = viewRef.current?.getURL()

  if (currentUrl && /^https?:\/\//i.test(currentUrl)) {
    void api.appOpenExternal(currentUrl).catch(() => {
      toast.error(t('Could not open the external browser'))
    })
  }
}
