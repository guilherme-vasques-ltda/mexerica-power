import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

/** A connector the server has not turned on: what is missing, and the request to send, ready to copy. */
export function TurnOnRequest({ name }: { name: string }) {
  const [copied, setCopied] = useState(false)
  const request = t(
    'Please turn on {name} on our Mexerica server, so I can sign in with my account.',
    {
      name,
    },
  )

  return (
    <div className="plugin-notice" role="status">
      <p className="font-medium text-main">{t('Not turned on yet')}</p>
      <p>
        {t(
          'Whoever runs this server still has to turn on {name}. Copy the request and send it to them. Then you sign in here with your own account.',
          { name },
        )}
      </p>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="mt-2"
        onClick={() => {
          navigator.clipboard.writeText(request).then(
            () => setCopied(true),
            () => toast.error(t('Could not copy'), request),
          )
        }}
      >
        {copied ? t('Copied') : t('Copy request')}
      </Button>
    </div>
  )
}
