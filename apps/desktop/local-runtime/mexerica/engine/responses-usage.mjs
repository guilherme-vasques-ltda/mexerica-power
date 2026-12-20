const metric = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null)

export function responseUsage(response, started, firstText, ended) {
  const { usage, status } = response ?? {}
  const { input_tokens_details: cache } = usage ?? {}

  return {
    outcome:
      status === 'completed' || status === 'incomplete' || status === 'cancelled'
        ? status
        : 'failed',
    durationMs: Math.round(ended - started),
    firstTextMs: firstText === undefined ? null : Math.round(firstText - started),
    inputTokens: metric(usage?.input_tokens),
    outputTokens: metric(usage?.output_tokens),
    totalTokens: metric(usage?.total_tokens),
    cacheReadTokens: metric(cache?.cached_tokens),
    cacheWriteTokens: metric(cache?.cache_write_tokens),
    reasoningTokens: metric(usage?.output_tokens_details?.reasoning_tokens),
  }
}

export function responsesUsage(now = () => performance.now()) {
  const records = []
  let started
  let firstText
  let terminal

  return {
    start() {
      started = now()
      firstText = undefined
      terminal = undefined
    },
    observe({ type, response, delta }) {
      if (started === undefined) return
      if (
        firstText === undefined &&
        delta &&
        (type === 'response.output_text.delta' || type === 'response.refusal.delta')
      )
        firstText = now()
      if (
        type === 'response.completed' ||
        type === 'response.incomplete' ||
        type === 'response.failed'
      )
        terminal = response
    },
    finish(stopReason) {
      if (started === undefined) return
      records.push(
        responseUsage(
          terminal ?? (stopReason === 'aborted' ? { status: 'cancelled' } : undefined),
          started,
          firstText,
          now(),
        ),
      )
      started = undefined
    },
    records: () => records,
  }
}
