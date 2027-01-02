type Answer = (request: Record<string, unknown>) => Promise<unknown>
let answer: Answer | undefined

export const registerHistory = (handler: Answer) => {
  answer = handler
}
export function historyReply(request: Record<string, unknown>) {
  if (
    request.action !== 'historyPreview' &&
    request.action !== 'historyRestore' &&
    request.action !== 'historyCopy'
  )
    return undefined

  return Promise.resolve(answer?.(request))
    .then((value) => JSON.stringify(value ?? null))
    .catch(() => 'null')
}
