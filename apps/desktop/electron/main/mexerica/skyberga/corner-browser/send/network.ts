import { X509Certificate } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type {
  OnBeforeRequestListenerDetails,
  OnBeforeSendHeadersListenerDetails,
  Request,
  Session,
  WebContents,
  WebFrameMain,
} from 'electron'
import type { CornerPost } from './transport.ts'

type Pin = { origin: string; fingerprint: string }
type Attempt = {
  url: URL
  frame: WebFrameMain
  expected: string
  signal: AbortSignal
  id?: number
  body?: Buffer
  post?: CornerPost
  reject: () => void
}

export function createSendNetwork(own: Session, page: () => WebContents | undefined) {
  const pins = new Map<string, string | null>()
  let current: Attempt | undefined
  let frozen = false
  let spoiled = false
  let reset: string | undefined

  function rememberCertificate(result: Request) {
    if (result.errorCode !== 0 || result.verificationResult !== 'OK') return
    try {
      const fingerprint = new X509Certificate(result.validatedCertificate.data).fingerprint256
      const known = pins.get(result.hostname)

      pins.set(result.hostname, known === undefined || known === fingerprint ? fingerprint : null)
    } catch {
      pins.set(result.hostname, null)
    }
  }

  function matches(
    request: OnBeforeRequestListenerDetails | OnBeforeSendHeadersListenerDetails,
    run: Attempt,
  ) {
    return (
      !run.signal.aborted &&
      request.method === 'POST' &&
      request.resourceType === 'mainFrame' &&
      request.webContentsId === page()?.id &&
      request.frame === run.frame &&
      request.initiatorOrigin === run.url.origin &&
      request.url === run.url.href
    )
  }

  own.webRequest.onBeforeSendHeaders((request, reply) => {
    if (!frozen) return reply({})
    const run = current

    if (run && request.id === run.id && run.body && matches(request, run)) {
      const headers = Object.fromEntries(
        Object.entries(request.requestHeaders).map(([name, value]) => [name.toLowerCase(), value]),
      )

      run.post = { url: run.url, body: run.body, headers }
    } else if (run && request.method === 'POST') run.reject()
    reply({ cancel: request.url !== reset || request.method !== 'GET' })
  })

  return {
    rememberCertificate,
    pin(url: URL): Pin | null {
      const fingerprint = pins.get(url.hostname)

      return fingerprint ? { origin: url.origin, fingerprint } : null
    },
    certificateCurrent(pin: Pin) {
      return pins.get(new URL(pin.origin).hostname) === pin.fingerprint
    },
    stillSafe: () => frozen && !spoiled,
    allows(request: OnBeforeRequestListenerDetails): boolean | undefined {
      if (request.resourceType === 'webSocket') return false
      if (!frozen) return undefined
      if (request.url === reset && request.method === 'GET' && request.resourceType === 'mainFrame')
        return request.webContentsId === page()?.id
      const run = current

      if (request.method !== 'POST') return false
      if (!run) {
        spoiled = true

        return false
      }
      if (run.id !== undefined || !matches(request, run) || request.uploadData.length !== 1) {
        spoiled = true
        run.reject()

        return false
      }
      const candidate = request.uploadData[0]?.bytes

      if (!candidate || candidate.length > 32_768 || candidate.toString('utf8') !== run.expected) {
        run.reject()

        return false
      }
      run.id = request.id
      run.body = Buffer.from(candidate)

      return true
    },
    isCapturing(url: string) {
      return frozen && current?.url.href === url
    },
    async capture(
      url: URL,
      frame: WebFrameMain,
      expected: string,
      signal: AbortSignal,
      click: () => Promise<boolean>,
    ): Promise<CornerPost | null> {
      if (frozen || signal.aborted) return null
      const reject = new AbortController()
      const until = AbortSignal.any([reject.signal, signal, AbortSignal.timeout(3000)])
      const run: Attempt = { url, frame, expected, signal: until, reject: () => reject.abort() }

      frozen = true
      spoiled = false
      current = run
      try {
        if (!(await click())) return null
        while (!run.post && !until.aborted) await delay(25, undefined, { signal: until })
        await delay(100, undefined, { signal: until })

        return until.aborted ? null : (run.post ?? null)
      } catch {
        return null
      } finally {
        current = undefined
      }
    },
    async fresh(url: URL) {
      const contents = page()

      if (reset || !contents || contents.isDestroyed()) return false
      frozen = true
      reset = url.href
      try {
        await contents.loadURL(reset)
        if (contents.isDestroyed() || contents.getURL() !== reset) return false
        contents.navigationHistory.clear()
        frozen = false

        return true
      } catch {
        return false
      } finally {
        reset = undefined
      }
    },
  }
}
