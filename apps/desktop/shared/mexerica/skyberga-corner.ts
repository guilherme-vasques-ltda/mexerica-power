export type CornerBrowserState =
  | { mode: 'working' | 'paused' | 'login' | 'manual' }
  | { mode: 'asking'; question: { id: string; title: string; timeout: string } }
  | { mode: 'stopped' | 'done'; result: string; canOpenPage: boolean }

export type CornerBrowserView = {
  state: CornerBrowserState
  site: string
  host: string
  expanded: boolean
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
