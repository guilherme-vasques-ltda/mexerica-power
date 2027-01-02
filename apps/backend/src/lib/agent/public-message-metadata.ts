export function publicMessageMetadata<Metadata extends object>(
  metadata:
    | (Metadata & { botPass?: unknown; startsQuestionChain?: unknown; typedInApp?: unknown })
    | undefined,
) {
  if (!metadata) return undefined
  const {
    botPass: _botPass,
    startsQuestionChain: _startsQuestionChain,
    typedInApp: _typedInApp,
    ...visible
  } = metadata

  return visible
}

/** A rolling deploy can still replay turn starts written by an older replica. */
export function publicTurnStartFrame(frame: string): string {
  if (!frame.startsWith('data: ') || !/"(?:botPass|startsQuestionChain|typedInApp)"/.test(frame))
    return frame
  const payload = JSON.parse(frame.slice('data: '.length)) as {
    type: string
    messages?: { metadata?: object }[]
  }

  if (payload.type !== 'atlas-turn-start' || !Array.isArray(payload.messages)) return frame
  const messages = payload.messages.map((message) => ({
    ...message,
    metadata: publicMessageMetadata(message.metadata),
  }))

  return `data: ${JSON.stringify({ ...payload, messages })}\n\n`
}
