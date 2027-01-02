export type CornerBrowserState =
  | { mode: 'working' | 'paused' | 'manual' | 'handoff' }
  | { mode: 'sending' }
  | { mode: 'login'; again?: boolean }
  | {
      mode: 'asking'
      question: {
        id: string
        title: string
        timeout: string
        send?: { site: string; to: string; message: string }
      }
    }
  | { mode: 'stopped' | 'done' | 'unconfirmed'; result: string; canOpenPage: boolean }

export type CornerBrowserView = {
  state: CornerBrowserState
  site: string
  host: string
  expanded: boolean
}

export const isCornerResult = (
  state: CornerBrowserState,
): state is Extract<CornerBrowserState, { result: string }> => 'result' in state

export const CORNER_PAGE_IPC = 'skyberga-corner-page'
export const CORNER_SEND_SETTLE_MS = 700

export type CornerBrowserPage = {
  current: () => Promise<CornerBrowserView | null>
  subscribe: (listener: (view: CornerBrowserView) => void) => () => void
  resize: (height: number) => Promise<void>
  action: (action: CornerBrowserAction) => Promise<'focus-required' | void>
}

export type CornerBrowserAction =
  | { type: 'answer'; id: string; yes: boolean }
  | {
      type:
        | 'pause'
        | 'resume'
        | 'stop'
        | 'close'
        | 'expand'
        | 'shrink'
        | 'take'
        | 'return'
        | 'open-page'
        | 'copy'
    }
