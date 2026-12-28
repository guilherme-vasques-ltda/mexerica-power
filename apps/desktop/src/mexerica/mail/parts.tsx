// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { t } from '../../i18n'

import type { AccountColor } from '../../../shared/mexerica/mail-contract'

export function AccountDot({ color }: { color: AccountColor }) {
  return <span aria-hidden data-mail-color={color} className="mail-dot" />
}

export function ListSkeleton() {
  return (
    <div className="space-y-3 p-3" aria-label={t('Loading…')} role="status">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="space-y-1.5">
          <div className="h-3 w-1/2 rounded bg-surface-muted" />
          <div className="h-3 w-4/5 rounded bg-surface-muted" />
        </div>
      ))}
    </div>
  )
}
