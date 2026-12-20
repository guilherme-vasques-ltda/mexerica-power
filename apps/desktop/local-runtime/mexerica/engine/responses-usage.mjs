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

export function responsesUsage(now = () => performance.now(), report = () => {}) {
  const records = []
  let started
  let firstText
  let dispatch

  const finish = (response) => {
    if (started === undefined) return
    const metrics = responseUsage(response, started, firstText, now())
    const returnedModel = response?.model
    const call = dispatch
      ? {
          ...dispatch,
          modelId:
            typeof returnedModel === 'string' &&
            /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(returnedModel)
              ? returnedModel
              : dispatch.modelId,
          ...metrics,
        }
      : undefined

    started = undefined
    dispatch = undefined
    records.push(metrics)
    if (call) report(call)
  }

  return {
    start() {
      started = now()
      firstText = undefined
      dispatch = undefined
    },
    dispatched(id, time, modelId) {
      if (id && time && started !== undefined)
        dispatch = { id, route: 'openai-responses', dispatchedAt: Number(time), modelId }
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
        type === 'response.failed' ||
        type === 'response.cancelled'
      )
        finish(response)
    },
    finish(stopReason) {
      finish(stopReason === 'aborted' ? { status: 'cancelled' } : undefined)
    },
    records: () => records,
  }
}
