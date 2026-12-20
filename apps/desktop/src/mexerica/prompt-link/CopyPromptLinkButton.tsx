// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Link2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { copyLinkWithFeedback } from '../../lib/copyLink'

import { buildPromptLink } from './buildPromptLink'
import { usePromptLinkEnabled } from './preference'

import type { PromptLinkInput } from './buildPromptLink'

/** One-click copy of a request link; hidden when the local switch is off. */
export function CopyPromptLinkButton({
  input,
  label,
  variant = 'ghost',
  ariaLabel,
}: {
  input: PromptLinkInput
  label?: string
  variant?: 'ghost' | 'secondary' | 'primary'
  ariaLabel?: string
}) {
  const enabled = usePromptLinkEnabled()

  if (!enabled) return null
  const link = buildPromptLink(input)
  const text = label ?? t('Copy request link')

  return (
    <Button
      variant={variant}
      size="sm"
      aria-label={ariaLabel ?? text}
      disabled={!link}
      onClick={() =>
        void copyLinkWithFeedback(link ?? '', (value) => navigator.clipboard.writeText(value), {
          onSuccess: () => toast.success(t('Request link copied'), undefined, { timeoutMs: 1500 }),
          onError: () => toast.error(t('Could not copy link'), t('Clipboard was blocked.')),
        })
      }
    >
      <Link2 aria-hidden className="size-3.5" />
      {label ? text : null}
    </Button>
  )
}
