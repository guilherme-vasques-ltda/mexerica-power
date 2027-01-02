// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Component } from 'react'

import type { ReactNode } from 'react'

type Props = { onFail: () => void; children: ReactNode }
type State = { failed: boolean }

/** A bar that cannot be drawn has no Stop on it, so the session ends with it. */
export class HudErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error('[skyberga] the bar could not be drawn', error)
    this.props.onFail()
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}
