import { useState } from 'react'

import { Button } from '../components/ui/button'
import { t } from '../i18n'

/** The short technical line behind an update error, ready to copy for support. */
export function UpdateErrorDetails({ detail }: { detail: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <details className="mt-2 text-[12px] text-tertiary">
      <summary className="cursor-pointer">{t('Details')}</summary>
      <pre className="mt-1.5 whitespace-pre-wrap break-words rounded-md bg-surface-sunken p-2 font-mono text-[11px] text-secondary">
        {detail}
      </pre>
      <Button
        variant="secondary"
        className="mt-1.5"
        onClick={() => {
          void navigator.clipboard.writeText(detail).then(() => setCopied(true))
        }}
      >
        {copied ? t('Copied') : t('Copy details')}
      </Button>
    </details>
  )
}
