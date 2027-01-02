import type { EngineHost } from './host.ts'
import type { Turn } from './turn.ts'

type Request = Omit<Turn, 'grant'>

/**
 * A turn whose process starts before its words exist, so the person does not wait for both. The
 * AI is not contacted, nor its key read, until `finish` brings the words.
 */
export function earlyTurn(host: EngineHost, instanceId: string, request: Request) {
  const stop = new AbortController()
  let words!: (prompt: string) => void
  let caller: Request | undefined
  let failed = false
  const ended = host.turn(instanceId, {
    ...request,
    prompt: '',
    starts: new Promise<string>((resolve) => {
      words = resolve
    }),
    signal: stop.signal,
    monitorStop: () => stop.abort(),
    text: (part) => caller?.text(part),
    onModelCall: (call) => caller?.onModelCall?.(call),
  })

  void ended.catch(() => {
    failed = true
  })

  return {
    cancel: () => stop.abort(),
    /** The same turn with its words; a process that is gone or was opened for another starts over. */
    finish(next: Request) {
      if (failed || next.model !== request.model || next.systemPrompt !== request.systemPrompt) {
        stop.abort()

        return ended.then(
          () => host.turn(instanceId, next),
          () => host.turn(instanceId, next),
        )
      }
      caller = next
      if (next.signal?.aborted) stop.abort()
      next.signal?.addEventListener('abort', () => stop.abort(), { once: true })
      words(next.prompt)

      return ended
    },
  }
}
