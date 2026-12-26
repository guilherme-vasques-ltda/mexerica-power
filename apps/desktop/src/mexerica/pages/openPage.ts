import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { OnlinePage } from '../../../shared/mexerica/pages'
import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

/** Shows a page as it is online; a private one through a link that works once. */
export async function showPage(page: OnlinePage, onOpen: OpenLink | undefined): Promise<boolean> {
  try {
    const { id, slug, url, visibility } = page
    const link =
      visibility === 'link' ? url : await window.api.mexericaPages({ kind: 'open', id, slug })

    if (onOpen?.(link, false)) return true
    toast.error(t('Could not open in browser'))
  } catch (error) {
    toast.apiError(t('Could not open in browser'), error, { fallback: t('Try again.') })
  }

  return false
}
