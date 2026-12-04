// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Loader2, RefreshCw } from 'lucide-react'

import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { MenuGroup, MenuGroupLabel, MenuItem } from '../../ui/menu'

type FooterProps = {
  lines: string[]
  /** The line that reports a failure, announced as an alert. */
  error?: string
  onRetry?: () => void
  retrying: boolean
  inPopover?: boolean
}

/** Connection notes at the foot of the model menu, as a labelled group, with a retry when it failed. */
export function ModelMenuFooter({ lines, error, onRetry, retrying, inPopover }: FooterProps) {
  if (lines.length === 0) return null
  const Icon = retrying ? Loader2 : RefreshCw
  const notes = lines.map((line) => (
    <span key={line} role={line === error ? 'alert' : 'status'} className="block">
      {line}
    </span>
  ))
  const icon = <Icon aria-hidden size={13} className={clsx(retrying && 'animate-spin')} />

  if (inPopover) {
    return (
      <div className="px-2 py-1 text-xs text-secondary">
        {notes}
        {onRetry && (
          <Button variant="ghost" size="xs" disabled={retrying} onClick={onRetry}>
            {icon}
            {t('Retry connection')}
          </Button>
        )}
      </div>
    )
  }

  return (
    <MenuGroup>
      <MenuGroupLabel className="max-w-64 text-xs font-normal normal-case tracking-normal">
        {notes}
      </MenuGroupLabel>
      {onRetry && (
        <MenuItem icon={icon} disabled={retrying} closeOnClick={false} onClick={onRetry}>
          {t('Retry connection')}
        </MenuItem>
      )}
    </MenuGroup>
  )
}
