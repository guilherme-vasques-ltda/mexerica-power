// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Component } from 'react'

import { t } from '../../i18n/index.ts'
import { captureRendererException } from '../../lib/analytics'

import type { ErrorInfo, ReactNode } from 'react'

export class PanelErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    captureRendererException(error, {
      kind: 'panel_render_error',
      panel: 'turn-changes',
      componentStack: info.componentStack,
    })
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="alert" className="p-4 text-[13px] text-secondary">
          {t('This panel could not be shown. Close it and try again.')}
        </p>
      )
    }

    return <>{this.props.children}</>
  }
}
