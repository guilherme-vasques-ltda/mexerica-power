// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button as BaseButton } from '@base-ui/react/button'
import { TowerControl } from 'lucide-react'

import { t } from '../../i18n'

import { BergaRow } from './BergaRow'

import type { BergaRowProps } from './BergaRow'

/** The same opener also works on a full-width page or with the list hidden. */
export function BergaActions({ row, shortcut }: { row: BergaRowProps; shortcut: boolean }) {
  return (
    <div
      data-berga-actions=""
      className="titlebar-no-drag relative ms-auto flex min-w-0 items-center gap-1"
    >
      {shortcut && <BergaRow {...row} toolbar />}
      <BaseButton
        aria-label={t('Control tower')}
        title={t('Control tower')}
        onClick={row.onOpenTower}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-secondary transition-colors hover:bg-[var(--sidebar-overlay-hover)] hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus motion-reduce:transition-none"
      >
        <TowerControl aria-hidden className="size-4" strokeWidth={1.8} />
        <span className="max-[1100px]:hidden">{t('Control tower')}</span>
      </BaseButton>
    </div>
  )
}
