export type HumanPageAsk = Readonly<{
  messageId: string
  sessionId: string
  generation: number
  signal: AbortSignal
}>

export type ChromePageClick = Readonly<{
  tag: string
  send: (
    signal: AbortSignal,
  ) => Promise<{ result: 'not_dispatched' | 'unknown'; finished: boolean }>
  stop: () => Promise<boolean>
}>
