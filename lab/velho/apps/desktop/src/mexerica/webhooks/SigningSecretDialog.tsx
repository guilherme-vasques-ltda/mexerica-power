import { Check as CheckIcon, Copy as CopyIcon } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { UiIcon } from '../../components/ui/ui-icon'
import { t } from '../../i18n'

/**
 * One-time reveal dialog for a newly generated or rotated webhook signing secret.
 * Never re-displays the secret once closed.
 */
export function SigningSecretDialog({
  secret,
  onClose,
}: {
  secret: string | null
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [shownFor, setShownFor] = useState<string | null>(secret)

  if (secret !== shownFor) {
    setShownFor(secret)
    setCopied(false)
  }

  async function copySecret() {
    if (!secret) return
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(t('Could not copy'))
    }
  }

  return (
    <Modal
      open={secret !== null}
      onClose={onClose}
      closeOnBackdrop={false}
      title={t('Webhook signing secret')}
      description={t('Copy this secret now. For your security, Mexerica will not show it again.')}
      width={540}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <Button type="button" variant="primary" size="sm" onClick={onClose}>
            {t('Done')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 px-5 py-4">
        <div className="flex items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-3 py-2">
          <code className="min-w-0 flex-1 select-all break-all font-mono text-[12px] text-main">
            {secret ?? ''}
          </code>
          <Button type="button" variant="secondary" size="sm" onClick={() => void copySecret()}>
            <UiIcon size={14} icon={copied ? CheckIcon : CopyIcon} className="mr-1.5 h-3.5 w-3.5" />
            {copied ? t('Copied') : t('Copy')}
          </Button>
        </div>
        <div>
          <p className="mb-1 text-[12px] font-medium text-secondary">{t('Verification header')}</p>
          <pre className="overflow-x-auto rounded-md border border-line-control bg-surface-sunken px-3 py-2 font-mono text-[11.5px] text-tertiary">
            {'X-Mexerica-Signature-256: t=<unix_s>,v1=HMAC-SHA256("${t}.${body}", secret)'}
          </pre>
        </div>
      </div>
    </Modal>
  )
}
