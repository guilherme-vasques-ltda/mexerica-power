// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check, CircleAlert, Loader2, X } from 'lucide-react'

import { t } from '../../i18n'

import type { Status } from './verifyKey'

const TONES = {
  ok: { Icon: Check, tone: 'text-success' },
  restricted: { Icon: CircleAlert, tone: 'text-warning' },
  failed: { Icon: X, tone: 'text-error' },
}

export function StatusLine({
  status,
  name,
  success,
}: {
  status?: Status
  name: string
  success: string
}) {
  if (!status || status === 'cancelled') return null
  if (status === 'checking')
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs text-secondary">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {t('Checking…')}
      </p>
    )
  const ok = status === 'ok'
  const warning = status === 'restricted' || status === 'unsupported'
  const { Icon, tone } = TONES[ok ? 'ok' : warning ? 'restricted' : 'failed']

  return (
    <p
      role={tone === 'text-error' ? 'alert' : 'status'}
      className={clsx('flex items-start gap-1.5 text-xs', tone)}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {ok ? success : statusText(status, name)}
    </p>
  )
}

function statusText(status: Status, name: string): string {
  switch (status) {
    case 'key':
      return t('{name} did not accept this key. Check that you copied the whole key.', { name })
    case 'unreached':
      return t('Could not reach {name}. Check your internet connection and try again.', { name })
    case 'unverified':
      return t('This provider lists models publicly. The key could not be verified.')
    case 'unsupported':
      return t('Test inconclusive')
    case 'restricted':
      return t('{name} accepted this key, but its permissions do not allow this check.', { name })
    case 'retired':
      return t('The provider retired this model. Nothing was sent.')
    case 'route':
      return t('This model cannot use tools on this connection. Nothing was sent.')
    case 'ok':
    case 'api':
    case 'cancelled':
    case 'checking':
      return t('{name} answered in an unexpected way. Try again in a few minutes.', { name })
  }
}
