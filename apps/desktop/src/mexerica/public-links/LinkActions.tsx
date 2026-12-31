import { Copy, ExternalLink } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { copyLinkWithFeedback } from '../../lib/copyLink'

export function LinkActions({ url, name }: { url: string; name: string }) {
  return (
    <>
      <IconButton
        label={t('Open {name}', { name })}
        icon={<ExternalLink aria-hidden />}
        onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
      />
      <IconButton
        label={t('Copy public link')}
        icon={<Copy aria-hidden />}
        onClick={() =>
          void copyLinkWithFeedback(url, (value) => navigator.clipboard.writeText(value), {
            onSuccess: () => toast.success(t('Link copied')),
            onError: () => toast.error(t('Could not copy the link')),
          })
        }
      />
    </>
  )
}
