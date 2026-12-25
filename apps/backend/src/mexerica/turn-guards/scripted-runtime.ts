// A scripted OpenAB runtime socket for driving the real ACP client in tests.
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'

import type { OpenAbAcpClientOptions } from '@/lib/claude-code-preview/openab-acp-client'

export class FakeSocket {
  static readonly OPEN = 1
  readonly sent: string[] = []
  readonly protocol: string
  readyState = 0
  closeCalls = 0
  readonly listeners = new Map<
    string,
    ((event: { code?: number; data?: string; message?: string; reason?: string }) => void)[]
  >()

  constructor(
    readonly url: string,
    readonly protocols: string[],
    autoOpen = true,
  ) {
    this.protocol = protocols.at(-1) ?? ''
    if (autoOpen) {
      queueMicrotask(() => {
        this.readyState = FakeSocket.OPEN
        this.emit('open', {})
      })
    }
  }

  addEventListener(
    type: string,
    listener: (event: { code?: number; data?: string; message?: string; reason?: string }) => void,
  ) {
    const current = this.listeners.get(type) ?? []

    current.push(listener)
    this.listeners.set(type, current)
  }

  removeEventListener(
    type: string,
    listener: (event: { code?: number; data?: string; message?: string; reason?: string }) => void,
  ) {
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
    this.closeCalls++
    this.emit('close', {})
  }

  receive(value: unknown) {
    this.emit('message', { data: JSON.stringify(value) })
  }

  fail() {
    this.emit('error', {})
  }

  reject(code: number, reason: string) {
    this.emit('close', { code, reason })
  }

  private emit(
    type: string,
    event: { code?: number; data?: string; message?: string; reason?: string },
  ) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

export async function connect(
  windows: Partial<OpenAbAcpClientOptions> = { promptTimeoutMs: 40, promptProgressTimeoutMs: 60 },
) {
  let socket: FakeSocket | undefined
  const client = await OpenAbAcpClient.connect({
    url: 'wss://runtime.invalid/acp',
    authKey: 'fixture-key',
    socketFactory: (url, protocols) => {
      socket = new FakeSocket(url, protocols)

      return socket
    },
    ...windows,
  })

  return { client, socket: socket! }
}

export async function promptId(socket: FakeSocket): Promise<number> {
  for (let i = 0; i < 20 && socket.sent.length === 0; i++) await Bun.sleep(0)

  return (JSON.parse(socket.sent[0]!) as { id: number }).id
}

export const update = (sessionId: string, body: Record<string, unknown>) => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId, update: body },
})
