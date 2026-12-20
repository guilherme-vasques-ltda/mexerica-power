// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Component } from 'react'

import { captureRendererException } from '../../lib/analytics'

import { isChunkLoadError, tryChunkReload } from './chunkReload'
import { PanelErrorCard } from './PanelErrorCard'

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
  dismissed: boolean
  lastResetKey: string | number | boolean | null | undefined
}

function normalizePanelError(error: unknown): Error {
  if (error instanceof Error) return error
  if (typeof error === 'string') return new Error(error)
  try {
    return new Error(JSON.stringify(error))
  } catch {
    return new Error(String(error))
  }
}

function isClosedResetKey(key: PanelErrorBoundaryProps['resetKey']): boolean {
  return key === false || key === null || key === undefined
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
      dismissed: false,
      lastResetKey: props.resetKey,
    }
  }

  static getDerivedStateFromError(error: unknown): Partial<PanelErrorBoundaryState> {
    return {
      error: normalizePanelError(error),
      isChunkError: isChunkLoadError(error),
      dismissed: false,
    }
  }

  static getDerivedStateFromProps(
    props: PanelErrorBoundaryProps,
    state: PanelErrorBoundaryState,
  ): Partial<PanelErrorBoundaryState> | null {
    if (Object.is(props.resetKey, state.lastResetKey)) return null
    // When a dismissed modal transitions to its closed key (e.g. open: true -> false),
    // keep it dismissed instead of re-mounting a cached failed React.lazy child.
    if (state.dismissed && isClosedResetKey(props.resetKey)) {
      return {
        lastResetKey: props.resetKey,
      }
    }

    return {
      error: null,
      isChunkError: false,
      dismissed: false,
      lastResetKey: props.resetKey,
    }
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
    this.setState({ error: null, isChunkError: false, dismissed: false })
    this.props.onReset?.()
  }

  handleReload = (): void => {
    window.location.reload()
  }

  handleDismiss = (): void => {
    this.setState({ dismissed: true })
    this.props.onClose?.()
  }

  render(): ReactNode {
    const { error, isChunkError, dismissed } = this.state

    if (dismissed) return <></>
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

    const closeHandler = variant === 'modal' || onClose ? this.handleDismiss : undefined

    return (
      <PanelErrorCard
        panel={panel}
        error={error}
        isChunkError={isChunkError}
        variant={variant}
        className={className}
        onReset={this.handleReset}
        onReload={this.handleReload}
        onClose={closeHandler}
      />
    )
  }
}
