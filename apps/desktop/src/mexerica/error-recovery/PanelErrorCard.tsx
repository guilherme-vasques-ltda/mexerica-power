// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertTriangle, RefreshCw, RotateCcw, X } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { PanelErrorVariant } from './PanelErrorBoundary'

const MAX_DETAIL_CHARS = 200

function formatDetail(message: string): string | null {
  const trimmed = message.trim()

  if (!trimmed) return null
  if (trimmed.length <= MAX_DETAIL_CHARS) return trimmed

  return `${trimmed.slice(0, MAX_DETAIL_CHARS)}…`
}

function PanelErrorActions({
  isChunkError,
  buttonSize,
  onReset,
  onReload,
  onClose,
}: {
  isChunkError: boolean
  buttonSize: 'xs' | 'sm'
  onReset: () => void
  onReload: () => void
  onClose?: () => void
}) {
  return (
    <div className="mt-3.5 flex flex-wrap items-center gap-2">
      <Button
        variant={isChunkError ? 'secondary' : 'primary'}
        size={buttonSize}
        type="button"
        onClick={onReset}
      >
        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.8} />
        {t('Try again')}
      </Button>
      <Button
        variant={isChunkError ? 'primary' : 'secondary'}
        size={buttonSize}
        type="button"
        onClick={onReload}
      >
        <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
        {t('Reload')}
      </Button>
      {onClose && (
        <Button variant="ghost" size={buttonSize} type="button" onClick={onClose}>
          <X className="h-3.5 w-3.5" strokeWidth={1.8} />
          {t('Close')}
        </Button>
      )}
    </div>
  )
}

export function PanelErrorCard({
  panel,
  error,
  isChunkError,
  variant,
  className,
  onReset,
  onReload,
  onClose,
}: {
  panel: string
  error: Error
  isChunkError: boolean
  variant: Exclude<PanelErrorVariant, 'silent'>
  className?: string
  onReset: () => void
  onReload: () => void
  onClose?: () => void
}) {
  const description = isChunkError
    ? t('A newer version is available, so this panel could not load. Reload to update.')
    : t('The rest of the window still works. Try again or switch to another view.')
  const detail = isChunkError ? null : formatDetail(error.message)
  const compact = variant === 'compact'

  const card = (
    <div
      role="alert"
      data-panel-error-boundary={panel}
      className={twMerge(
        'w-full rounded-xl border border-line-control bg-surface-raised text-left text-main shadow-sm',
        compact ? 'max-w-xs p-3.5' : 'max-w-md p-5',
        variant === 'modal' && 'relative z-10 shadow-[var(--surface-shadow-raised)]',
      )}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle
          aria-hidden="true"
          className={twMerge(
            'mt-0.5 flex-shrink-0 text-error',
            compact ? 'h-3.5 w-3.5' : 'h-4 w-4',
          )}
          strokeWidth={2}
        />
        <div className="min-w-0 flex-1">
          <div className={compact ? 'text-[13px] font-semibold' : 'text-[14px] font-semibold'}>
            {t('This panel could not be displayed.')}
          </div>
          <p
            className={twMerge(
              'mt-1 leading-relaxed text-secondary',
              compact ? 'text-[12px]' : 'text-[13px]',
            )}
          >
            {description}
          </p>
          {detail && (
            <details className="mt-2.5 text-[12px] text-tertiary">
              <summary className="cursor-pointer select-none">
                {t('Show technical details')}
              </summary>
              <div
                data-ph-mask=""
                className="mt-1.5 break-words rounded-md border border-line-control bg-surface-muted px-2.5 py-1.5 font-mono leading-4"
              >
                {detail}
              </div>
            </details>
          )}
          <PanelErrorActions
            isChunkError={isChunkError}
            buttonSize={compact ? 'xs' : 'sm'}
            onReset={onReset}
            onReload={onReload}
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  )

  if (variant === 'modal') {
    return (
      <div
        className={twMerge(
          'titlebar-no-drag fixed inset-0 z-modal flex items-center justify-center p-4',
          className,
        )}
      >
        <div
          aria-hidden="true"
          data-panel-error-backdrop=""
          className="absolute inset-0 bg-[var(--modal-scrim)]"
          onClick={onClose}
        />
        {card}
      </div>
    )
  }

  return (
    <div
      className={twMerge(
        'flex min-h-0 min-w-0 flex-1 items-center justify-center',
        compact ? 'p-3' : 'h-full w-full p-6',
        className,
      )}
    >
      {card}
    </div>
  )
}
