export type HumanPageAsk = Readonly<{
  messageId: string
  sessionId: string
  generation: number
  signal: AbortSignal
}>
