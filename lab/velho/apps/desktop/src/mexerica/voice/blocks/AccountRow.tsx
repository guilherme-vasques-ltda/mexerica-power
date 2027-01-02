import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { providerMarkFor } from '../../connect-ai/logos/marks'
import { ProviderLogo } from '../../connect-ai/logos/ProviderLogo'
import { voiceKeyStatusText } from '../providers'

import type { SavedKey } from '../saved-keys'
import type { ReactNode } from 'react'

export function AccountRow({
  provider,
  name,
  uses,
  status,
  open,
  onToggle,
  children,
}: {
  provider: string
  name: string
  uses: string[]
  status: SavedKey<string>['status'] | undefined
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const id = useId()
  const logo = providerMarkFor(provider)

  return (
    <li>
      <Button
        variant="ghost"
        className="h-auto w-full justify-between whitespace-normal rounded-lg px-3 py-2 text-start"
        aria-expanded={open}
        aria-controls={id}
        aria-labelledby={`${id}-name`}
        aria-describedby={open ? `${id}-uses` : `${id}-uses ${id}-status`}
        onClick={onToggle}
      >
        <span className="flex min-w-0 items-center gap-3">
          {logo ? (
            <ProviderLogo id={logo} />
          ) : (
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-[14px] font-semibold text-primary"
            >
              {name.slice(0, 1)}
            </span>
          )}
          <span className="min-w-0">
            <span id={`${id}-name`} className="block text-[14px] text-primary">
              {name}
            </span>
            <span id={`${id}-uses`} className="block text-[12px] font-normal text-secondary">
              {uses.length
                ? t('Used for: {uses}', { uses: uses.join(', ') })
                : t('Nothing on this server uses it yet.')}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {!open && (
            <span
              id={`${id}-status`}
              className={clsx(
                'text-[12px]',
                status === 'ok' && 'text-success',
                status === 'invalid' && 'text-warning',
              )}
            >
              {voiceKeyStatusText(status, undefined, true)}
            </span>
          )}
          <ChevronDown aria-hidden className={clsx('size-4', open && 'rotate-180')} />
        </span>
      </Button>
      <div id={id} hidden={!open}>
        {open && <div className="space-y-2 px-3 pb-3 pt-1">{children}</div>}
      </div>
    </li>
  )
}
