import { Copy, Loader2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { CopyTransferSource } from '../../../shared/mexerica/copy-transfer.ts'

let latest = 0

export function CopyTransferButton({ source }: { source: CopyTransferSource }) {
  const [copying, setCopying] = useState(false)
  const copyOne = window.api?.fileTransferCopyOne

  if (!copyOne) return null

  const copy = async () => {
    if (copying) return
    const request = ++latest

    setCopying(true)
    try {
      const result = await copyOne(source)

      if (request !== latest || result === 'superseded') return
      if (result === 'copied') toast.success(t('Copied'))
      else if (result === 'clipboard-changed')
        toast.info(
          t('Could not copy file'),
          t(
            'You copied something else while the file was loading, so we kept that. To paste the file, copy it again.',
          ),
        )
      else if (result === 'clipboard-unreadable')
        toast.error(
          t('Could not copy file'),
          t(
            'We could not check what you had already copied, so we kept it. Download the file instead.',
          ),
        )
      else if (result === 'unavailable')
        toast.error(t('Could not copy file'), t('This file expired or you no longer have access.'))
      else if (result === 'too-large') toast.error(t('Could not copy file'), t('File is too large'))
      else toast.error(t('Could not copy file'), t('Try again.'))
    } catch (error) {
      if (request === latest)
        toast.apiError(t('Could not copy file'), error, { fallback: t('Try again.') })
    } finally {
      setCopying(false)
    }
  }
  const label = copying ? t('Copying file…') : t('Copy file')

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => void copy()}
        aria-label={label}
        aria-disabled={copying || undefined}
        title={label}
        className="relative h-[30px] w-[30px] shrink-0"
      >
        {copying ? (
          <Loader2 aria-hidden className="h-3.5 w-3.5 motion-safe:animate-spin" />
        ) : (
          <Copy aria-hidden className="h-3.5 w-3.5" />
        )}
      </Button>
      <span role="status" className="sr-only">
        {copying ? label : ''}
      </span>
    </>
  )
}
