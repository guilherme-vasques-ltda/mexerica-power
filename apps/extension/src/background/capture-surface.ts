// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { debuggerAttachment, detachDebugger } from './debugger-hub'

const stopping = new Map<number, symbol>()

export type CaptureSource = { tabId?: number; sessionId?: string }

export function untilCaptureEnds<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)

    void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
}

export async function captureSurface(
  tabId: number,
  quality: number,
  signal: AbortSignal,
  deadline: AbortSignal,
): Promise<string> {
  const attachment = debuggerAttachment(tabId)

  if (!attachment || stopping.get(tabId) === attachment)
    throw new Error('This tab is not available.')
  signal.throwIfAborted()

  const startedAt = Date.now()
  let accept!: (data: string) => void
  const firstFrame = new Promise<string>((resolve) => {
    accept = resolve
  })
  const listen = (source: CaptureSource, method: string, params?: Record<string, unknown>) => {
    if (
      signal.aborted ||
      source.tabId !== tabId ||
      source.sessionId !== undefined ||
      debuggerAttachment(tabId) !== attachment ||
      method !== 'Page.screencastFrame'
    )
      return
    const data = params?.data
    const metadata = params?.metadata
    const timestamp =
      metadata && typeof metadata === 'object' ? Reflect.get(metadata, 'timestamp') : undefined

    if (
      typeof timestamp !== 'number' ||
      !Number.isFinite(timestamp) ||
      timestamp * 1000 < startedAt ||
      typeof data !== 'string' ||
      !data
    )
      return
    chrome.debugger.onEvent.removeListener(listen)
    accept(data)
  }
  const target = { tabId }

  chrome.debugger.onEvent.addListener(listen)
  try {
    const [, frame] = await untilCaptureEnds(
      Promise.all([
        chrome.debugger.sendCommand(target, 'Page.startScreencast', { format: 'jpeg', quality }),
        firstFrame,
      ]),
      signal,
    )

    signal.throwIfAborted()

    return frame
  } finally {
    chrome.debugger.onEvent.removeListener(listen)
    if (debuggerAttachment(tabId) === attachment) {
      stopping.set(tabId, attachment)
      const cleanup = untilCaptureEnds(
        chrome.debugger.sendCommand(target, 'Page.stopScreencast'),
        deadline,
      )
        .catch(async () => {
          if (debuggerAttachment(tabId) === attachment) await detachDebugger(tabId, true)
        })
        .finally(() => {
          if (stopping.get(tabId) === attachment) stopping.delete(tabId)
        })

      await untilCaptureEnds(cleanup, deadline)
    }
  }
}
