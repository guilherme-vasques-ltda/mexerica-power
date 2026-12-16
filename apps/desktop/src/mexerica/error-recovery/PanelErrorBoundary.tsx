// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertTriangle, RefreshCw, RotateCcw, X } from 'lucide-react'
import { Component } from 'react'
import { twMerge } from 'tailwind-merge'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { captureRendererException } from '../../lib/analytics'

import { isChunkLoadError, tryChunkReload } from './chunkReload'

import type { ErrorInfo, ReactNode } from 'react'

export type PanelErrorVariant = 'panel' | 'compact' | 'modal' | 'silent'

export type PanelErrorFallbackInfo = {
  error: Error
  isChunkError: boolean
  reset: () => void
  reload: () => void
}

export type PanelErrorBoundaryProps = {
  panel: string
  children: ReactNode
  resetKey?: string | number | boolean | null
  variant?: PanelErrorVariant
  className?: string
  onReset?: () => void
  onClose?: () => void
  fallback?: ReactNode | ((info: PanelErrorFallbackInfo) => ReactNode)
}

type PanelErrorBoundaryState = {
  error: Error | null
  isChunkError: boolean
  lastResetKey: string | number | boolean | null | undefined
}

const MAX_DETAIL_CHARS = 200

function normalizePanelError(error: unknown): Error {
  if (error instanceof Error) return error
  if (typeof error === 'string') return new Error(error)
  try {
    return new Error(JSON.stringify(error))
  } catch {
    return new Error(String(error))
  }
}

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

function PanelErrorCard({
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
        variant === 'modal' && 'relative z-10 shadow-2xl',
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className={twMerge(
            'flex flex-shrink-0 items-center justify-center rounded-md border border-error/35 bg-error/10 text-error',
            compact ? 'h-7 w-7' : 'h-9 w-9',
          )}
        >
          <AlertTriangle className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} strokeWidth={2} />
        </div>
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
            <div
              data-ph-mask=""
              className="mt-2.5 break-words rounded-md border border-line-control bg-surface-muted px-2.5 py-1.5 font-mono text-[11.5px] leading-4 text-tertiary"
            >
              {detail}
            </div>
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
        <div aria-hidden="true" className="absolute inset-0 bg-black/50" onClick={onClose} />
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

export class PanelErrorBoundary extends Component<
  PanelErrorBoundaryProps,
  PanelErrorBoundaryState
> {
  constructor(props: PanelErrorBoundaryProps) {
    super(props)
    this.state = {
      error: null,
      isChunkError: false,
      lastResetKey: props.resetKey,
    }
  }

  static getDerivedStateFromError(error: unknown): Partial<PanelErrorBoundaryState> {
    return {
      error: normalizePanelError(error),
      isChunkError: isChunkLoadError(error),
    }
  }

  static getDerivedStateFromProps(
    props: PanelErrorBoundaryProps,
    state: PanelErrorBoundaryState,
  ): Partial<PanelErrorBoundaryState> | null {
    if (!Object.is(props.resetKey, state.lastResetKey)) {
      return {
        error: null,
        isChunkError: false,
        lastResetKey: props.resetKey,
      }
    }

    return null
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const isChunkError = isChunkLoadError(error)

    captureRendererException(error, {
      kind: 'panel_render_error',
      panel: this.props.panel,
      chunk_error: isChunkError,
      componentStack: info.componentStack,
    })

    if (isChunkError) tryChunkReload()
  }

  handleReset = (): void => {
    this.setState({ error: null, isChunkError: false })
    this.props.onReset?.()
  }

  handleReload = (): void => {
    window.location.reload()
  }

  render(): ReactNode {
    const { error, isChunkError } = this.state

    if (!error) return <>{this.props.children}</>

    const { fallback, variant = 'panel', panel, className, onClose } = this.props

    if (fallback !== undefined) {
      const rendered =
        typeof fallback === 'function'
          ? fallback({
              error,
              isChunkError,
              reset: this.handleReset,
              reload: this.handleReload,
            })
          : fallback

      return <>{rendered}</>
    }

    if (variant === 'silent') return <></>

    return (
      <PanelErrorCard
        panel={panel}
        error={error}
        isChunkError={isChunkError}
        variant={variant}
        className={className}
        onReset={this.handleReset}
        onReload={this.handleReload}
        onClose={onClose}
      />
    )
  }
}
