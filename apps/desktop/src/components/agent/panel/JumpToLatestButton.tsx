// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ArrowDownToLine } from 'lucide-react'

import { t } from '../../../i18n'

/** Floats over the transcript bottom while the reader is up in history; names how
 *  many messages arrived since they left the bottom. */
export function JumpToLatestButton({
  unseen,
  onClick,
  visible = true,
  bottomOffset = 0,
}: {
  unseen: number
  onClick: () => void
  visible?: boolean
  bottomOffset?: number
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible || undefined}
      inert={!visible}
      style={{ bottom: `calc(0.75rem + ${String(bottomOffset)}px)` }}
      className={clsx(
        'absolute left-1/2 z-20 flex h-9 -translate-x-1/2 items-center justify-center gap-1.5 rounded-full border border-line-control/80 bg-surface-raised/95 text-secondary shadow-[shadow:var(--surface-shadow)] backdrop-blur-md transition-[opacity,transform,color,border-color,background-color] duration-150 ease-out motion-reduce:transition-none hover:border-action-primary/60 hover:bg-surface-hover/95 hover:text-main',
        visible
          ? 'translate-y-0 opacity-100 hover:-translate-y-0.5'
          : 'pointer-events-none translate-y-2 opacity-0',
        unseen > 0 ? 'px-3.5 text-[13px] font-medium text-main' : 'w-9',
      )}
      title={t('Jump to latest')}
      aria-label={unseen > 0 ? undefined : t('Jump to latest')}
    >
      <ArrowDownToLine className="h-4 w-4" strokeWidth={1.8} />
      {unseen > 0 && (
        <span>
          {unseen === 1
            ? t('1 new message')
            : t('{n} new messages', { n: unseen.toLocaleString() })}
        </span>
      )}
    </button>
  )
}
