// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Component } from 'react'

import { t } from '../../i18n/index.ts'

import type { ReactNode } from 'react'

export class PanelErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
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
