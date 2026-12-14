// A scripted OpenAB runtime socket for driving the real ACP client in tests.
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'

import type { OpenAbAcpClientOptions } from '@/lib/claude-code-preview/openab-acp-client'

type Listener = (event: { data?: string; reason?: string }) => void

export class ScriptedSocket {
  readonly sent: string[] = []
  readyState = 0
  readonly protocol: string
  private readonly listeners = new Map<string, Listener[]>()

  constructor(protocols: string[]) {
    this.protocol = protocols.at(-1) ?? ''
    queueMicrotask(() => {
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  removeEventListener(type: string, listener: Listener) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((candidate) => candidate !== listener),
    )
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.readyState = 3
    this.emit('close', {})
  }

  receive(value: unknown) {
    this.emit('message', { data: JSON.stringify(value) })
  }

  private emit(type: string, event: { data?: string; reason?: string }) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

export async function connect(
  windows: Partial<OpenAbAcpClientOptions> = { promptTimeoutMs: 40, promptProgressTimeoutMs: 60 },
) {
  let socket: ScriptedSocket | undefined
  const client = await OpenAbAcpClient.connect({
    url: 'wss://runtime.invalid/acp',
    authKey: 'fixture-key',
    socketFactory: (_url, protocols) => {
      socket = new ScriptedSocket(protocols)

      return socket
    },
    ...windows,
  })

  return { client, socket: socket! }
}

export async function promptId(socket: ScriptedSocket): Promise<number> {
  for (let i = 0; i < 20 && socket.sent.length === 0; i++) await Bun.sleep(0)

  return (JSON.parse(socket.sent[0]!) as { id: number }).id
}

export const update = (sessionId: string, body: Record<string, unknown>) => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId, update: body },
})
