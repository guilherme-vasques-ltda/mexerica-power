// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Component } from 'react'

import { t } from '../../i18n/index.ts'

import type { ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { failed: boolean }

/** Keeps a render failure in the simulator panel from taking the chat down. */
export class SimulatorErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  render() {
    if (this.state.failed)
      return (
        <section
          role="alert"
          className="min-w-0 flex-1 overflow-auto p-4 text-[13px] text-status-danger"
        >
          {t('Could not show the mobile simulator.')}
        </section>
      )

    return <>{this.props.children}</>
  }
}
