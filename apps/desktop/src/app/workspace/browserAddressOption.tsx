// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Globe } from 'lucide-react'

import { t } from '../../i18n'
import { browserAddressUrl } from '../../lib/browserUrl'

import type { NewTabOption } from '../../lib/launcherMatch'

/** The omnibox row: typed text that reads as an address opens in a Browser tab. */
export function browserAddressOption(
  query: string,
  teamId: string,
  onOpenPath: (href: string, label: string, newTab: boolean) => void,
): NewTabOption | null {
  const url = browserAddressUrl(query)

  if (!url) return null
  const href = `/teams/${encodeURIComponent(teamId)}/browser?${new URLSearchParams({ url })}`

  return {
    id: `browser:${url}`,
    label: url,
    detail: t('Open in browser tab'),
    icon: (
      <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center text-secondary">
        <Globe className="h-3.5 w-3.5" strokeWidth={1.7} />
      </span>
    ),
    open: (newTab) => onOpenPath(href, url, newTab),
  }
}
