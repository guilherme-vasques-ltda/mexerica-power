// Loaded before a backend: a live voice provider that says back what it hears, never OpenAI.
import './cli-release-stub.ts'

import { LIVE_MODELS } from '../../apps/backend/src/mexerica/voice/live-catalog.ts'

const HTTP = 'https://api.openai.com/'
const LIVE = 'wss://api.openai.com/'
const realFetch = globalThis.fetch

globalThis.fetch = Object.assign(
  (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)

    return url.startsWith(HTTP)
      ? Promise.resolve(Response.json({ data: [{ id: LIVE_MODELS.openai![0] }] }))
      : realFetch(input, init)
  },
  { preconnect: realFetch.preconnect },
)

/** The few parts of a socket the server uses with the provider. */
class LiveProvider extends EventTarget {
  binaryType = 'arraybuffer'
  bufferedAmount = 0
  private open = true

  constructor() {
    super()
    setTimeout(() => this.dispatchEvent(new Event('open')), 5)
  }

  send(text: string) {
    const sent = JSON.parse(text) as { type: string; audio?: string }

    if (sent.type === 'session.start')
      this.say({
        type: 'session.started',
        session: { id: 'e2e', expires_at: Math.floor(Date.now() / 1000) + 3600 },
      })
    else if (sent.type === 'session.input_audio.append')
      this.say({ type: 'session.output_audio.delta', delta: sent.audio })
    else if (sent.type === 'session.close') {
      this.say({ type: 'session.closed', reason: 'close_requested', usage: { seconds: 1 } })
      this.close()
    }
  }

  close() {
    if (!this.open) return
    this.open = false
    queueMicrotask(() => this.dispatchEvent(new Event('close')))
  }

  private say(answer: object) {
    queueMicrotask(() =>
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(answer) })),
    )
  }
}

globalThis.WebSocket = new Proxy(globalThis.WebSocket, {
  construct: (target, args: [string, never]) =>
    String(args[0]).startsWith(LIVE) ? new LiveProvider() : new target(...args),
})
