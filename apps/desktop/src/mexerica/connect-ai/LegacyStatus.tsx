import clsx from 'clsx'
import { Check, Loader2, X } from 'lucide-react'

import { t } from '../../i18n'

import type { Status } from './verifyLegacy'

/** What the test of the key found, in plain words. */
export function LegacyStatus({
  status,
  name,
  other,
}: {
  status: Status
  name: string
  other: boolean
}) {
  if (status.kind === 'idle') return null
  if (status.kind === 'checking')
    return (
      <p className="flex items-center gap-1.5 text-xs text-secondary">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {t('Testing the key…')}
      </p>
    )
  const text = statusText(status, name, other)

  return (
    <p
      role={status.kind === 'ok' ? 'status' : 'alert'}
      className={clsx(
        'flex items-start gap-1.5 text-xs',
        status.kind === 'ok' ? 'text-success' : 'text-error',
      )}
    >
      {status.kind === 'ok' ? (
        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      ) : (
        <X className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      )}
      {text}
    </p>
  )
}

function statusText(status: Status, name: string, other: boolean): string {
  switch (status.kind) {
    case 'ok':
      return t('Key accepted. {count} models ready to use.', { count: status.count })
    case 'key':
      return t('{name} did not accept this key. Check that you copied the whole key.', { name })
    case 'unreached':
      return t('Could not reach {name}. Check your internet connection and try again.', { name })
    case 'nomodels':
      return other
        ? t('Enter the model name.')
        : t('{name} listed no models. Use Advanced to enter one.', { name })
    case 'api':
    case 'idle':
    case 'checking':
      return other
        ? t('This address did not answer like a compatible AI. Check the address.')
        : t('{name} answered in an unexpected way. Try again in a few minutes.', { name })
  }
}
